import '../core/api/api_client.dart';
import '../models/client_profile.dart';
import '../models/json.dart';
import '../models/profile.dart' show Clearance;

/// Leer y corregir una ficha a mano: la propia (`/api/me/...`) o la de un cliente (`/api/clients/:id/...`).
/// Cada cambio devuelve la ficha como quedó.
abstract interface class FichaApi {
  Future<ClientProfile> load();

  /// Solo los campos de [patch] (como `profilePatchSchema`); `null` borra el dato.
  Future<ClientProfile> patch(Map<String, Object?> patch);

  Future<ClientProfile> addInjury({required String joint, String? side, required String description});

  Future<ClientProfile> updateInjury(String id, {String? status, String? description});
}

/// El filtro de salud solo lo responde la persona (`PUT /api/me/parq`): el equipo lo ve, no lo cambia.
abstract interface class HealthApi {
  /// Vuelve a responder las seis preguntas completas.
  Future<Clearance> saveParq(Map<String, bool> answers);

  /// Declara el visto bueno de un médico o profesional.
  Future<Clearance> attest();
}

/// La ficha de quien usa la app.
class MyFichaApi implements FichaApi, HealthApi {
  MyFichaApi(this.api);
  final ApiClient api;

  @override
  Future<ClientProfile> load() async => ClientProfile.fromJson(asJson(await api.get('/api/me/profile')));

  @override
  Future<ClientProfile> patch(Map<String, Object?> patch) async =>
      ClientProfile.fromJson(asJson(await api.patch('/api/me/profile', body: patch)));

  @override
  Future<ClientProfile> addInjury({required String joint, String? side, required String description}) async =>
      ClientProfile.fromJson(
        asJson(await api.post('/api/me/injuries', body: {'joint': joint, 'side': side, 'description': description})),
      );

  @override
  Future<ClientProfile> updateInjury(String id, {String? status, String? description}) async => ClientProfile.fromJson(
    asJson(
      await api.patch(
        '/api/me/injuries/${Uri.encodeComponent(id)}',
        body: {'status': ?status, 'description': ?description},
      ),
    ),
  );

  @override
  Future<Clearance> saveParq(Map<String, bool> answers) async =>
      Clearance.fromJson(asJson(await api.put('/api/me/parq', body: answers)));

  @override
  Future<Clearance> attest() async =>
      Clearance.fromJson(asJson(await api.post('/api/me/clearance/attest', body: {'confirm': true})));
}


/// La ficha de un cliente para su equipo (`/api/clients/:id/...`, en la organización activa).
class ClientFichaApi implements FichaApi {
  ClientFichaApi(this.api, this.userId);
  final ApiClient api;
  final String userId;

  String get _base => '/api/clients/${Uri.encodeComponent(userId)}';

  @override
  Future<ClientProfile> load() async => ClientProfile.fromJson(asJson(await api.get('$_base/profile')));

  @override
  Future<ClientProfile> patch(Map<String, Object?> patch) async =>
      ClientProfile.fromJson(asJson(await api.patch('$_base/profile', body: patch)));

  @override
  Future<ClientProfile> addInjury({required String joint, String? side, required String description}) async =>
      ClientProfile.fromJson(
        asJson(await api.post('$_base/injuries', body: {'joint': joint, 'side': side, 'description': description})),
      );

  @override
  Future<ClientProfile> updateInjury(String id, {String? status, String? description}) async => ClientProfile.fromJson(
    asJson(
      await api.patch(
        '$_base/injuries/${Uri.encodeComponent(id)}',
        // Lo que corrige el profesional queda confirmado por él.
        body: {'status': ?status, 'description': ?description, 'confirm': true},
      ),
    ),
  );

  /// Las notas internas del equipo (el cliente no las ve).
  Future<String?> notes() async => str(asJson(await api.get(_base))['notes']);

  Future<String?> saveNotes(String? notes) async =>
      str(asJson(await api.patch(_base, body: {'notes': notes}))['notes']);
}
