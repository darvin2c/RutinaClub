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
