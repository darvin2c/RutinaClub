import '../core/api/api_client.dart';
import '../models/client_profile.dart';
import '../models/json.dart';

/// Leer y corregir una ficha a mano: la propia (`/api/me/...`) o la de un cliente (`/api/clients/:id/...`).
/// Cada cambio devuelve la ficha como quedó.
abstract interface class FichaApi {
  Future<ClientProfile> load();

  /// Solo los campos de [patch] (como `profilePatchSchema`); `null` borra el dato.
  Future<ClientProfile> patch(Map<String, Object?> patch);

  Future<ClientProfile> addInjury({required String joint, String? side, required String description});

  Future<ClientProfile> updateInjury(String id, {String? status, String? description});
}

/// La ficha de quien usa la app.
class MyFichaApi implements FichaApi {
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
