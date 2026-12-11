import 'dart:convert';

import 'package:dio/dio.dart';

import '../core/api/api_client.dart';
import '../models/account.dart';
import '../models/diet.dart';
import '../models/json.dart';
import '../models/notification.dart';
import '../models/org.dart';
import '../models/tracking.dart';
import '../models/training.dart';

/// Better Auth con email y contraseña; devuelve el token Bearer.
class AuthRepository {
  AuthRepository(this.api);
  final ApiClient api;

  Future<String> signIn({required String email, required String password}) =>
      _token('/api/auth/sign-in/email', {'email': email.trim(), 'password': password});

  Future<String> signUp({required String name, required String email, required String password}) =>
      _token('/api/auth/sign-up/email', {'name': name.trim(), 'email': email.trim(), 'password': password});

  Future<void> signOut() async {
    try {
      await api.post('/api/auth/sign-out');
    } catch (_) {
      // Salir funciona aunque no haya red: el token se borra igual.
    }
  }

  /// Devuelve el token nuevo si se cerraron las demás sesiones (el anterior deja de servir).
  Future<String?> changePassword({required String current, required String next, required bool signOutOthers}) async {
    final res = await api.postRaw(
      '/api/auth/change-password',
      body: {'currentPassword': current, 'newPassword': next, 'revokeOtherSessions': signOutOthers},
    );
    final data = res.data;
    final token = res.headers.value('set-auth-token') ?? (data is Map ? data['token'] as String? : null);
    return token == null || token.isEmpty ? null : token;
  }

  /// Manda el correo con el enlace para elegir otra contraseña (se abre en el panel web). La API
  /// responde igual exista o no la cuenta: no revela quién tiene una.
  Future<void> requestPasswordReset(String email) =>
      api.post('/api/auth/request-password-reset', body: {'email': email.trim()});

  Future<void> sendVerification(String email) =>
      api.post('/api/auth/send-verification-email', body: {'email': email});

  Future<List<AccountSession>> sessions() async =>
      listOf(await api.get('/api/auth/list-sessions'), AccountSession.fromJson);

  Future<String?> currentSessionId() async {
    final data = await api.get('/api/auth/get-session');
    return data is Map && data['session'] is Map ? (data['session'] as Map)['id'] as String? : null;
  }

  Future<void> revokeSession(String token) => api.post('/api/auth/revoke-session', body: {'token': token});

  Future<void> revokeOtherSessions() => api.post('/api/auth/revoke-other-sessions');

  /// 409 con `reason: OWNS_ORGANIZATIONS` si es dueño de alguna organización.
  Future<void> deleteAccount(String password) => api.post('/api/auth/delete-user', body: {'password': password});

  Future<String> _token(String path, Json body) async {
    final res = await api.postRaw(path, body: body);
    final header = res.headers.value('set-auth-token');
    final data = res.data;
    final token = header ?? (data is Map ? data['token'] as String? : null);
    if (token == null || token.isEmpty) {
      throw const ApiException('unauthenticated', 'No se pudo iniciar sesión. Intenta de nuevo.');
    }
    return token;
  }
}

/// Yo, organizaciones, invitaciones.
class AccountRepository {
  AccountRepository(this.api);
  final ApiClient api;

  Future<Me> me() async => Me.fromJson(asJson(await api.get('/api/me')));

  Future<Person> updateMe({String? name, String? phone}) async => Person.fromJson(
        asJson(await api.patch('/api/me', body: {'name': ?name, 'phone': ?phone})),
      );

  Future<Person> uploadPhoto(UploadImage image) async => Person.fromJson(
        asJson(await api.put('/api/me/photo', body: FormData.fromMap({'file': image.toMultipart()}))),
      );

  Future<Person> removePhoto() async => Person.fromJson(asJson(await api.delete('/api/me/photo')));

  Future<PublicInvitation> invitation(String id) async =>
      PublicInvitation.fromJson(asJson(await api.get('/api/public/invitations/${Uri.encodeComponent(id)}')));

  Future<Org> acceptInvitation(String id) async {
    final res = asJson(await api.post('/api/invitations/${Uri.encodeComponent(id)}/accept'));
    return Org.fromJson(asJson(res['org']));
  }

  /// Crea un espacio: `gym` (organización) o `trainer` (profesional independiente). Quien lo crea es dueño.
  Future<Org> createOrg({required String name, required String kind}) async =>
      Org.fromJson(asJson(await api.post('/api/orgs', body: {'name': name, 'kind': kind})));

  /// Mi ficha en la organización activa: el equipo asignado, con su teléfono.
  Future<ClientTeam> myTeam(String userId) async =>
      ClientTeam.fromJson(asJson(await api.get('/api/clients/${Uri.encodeComponent(userId)}')));
}

/// Plan, rutina y entrenamientos (organización activa).
class TrainingRepository {
  TrainingRepository(this.api);
  final ApiClient api;

  Future<Plan> plan() async => Plan.fromJson(asJson(await api.get('/api/me/plan')));

  Future<Workout> startWorkout(String routineDayId) async =>
      Workout.fromJson(asJson(await api.post('/api/workouts', body: {'routineDayId': routineDayId})));

  Future<List<Workout>> workouts({int limit = 20}) async =>
      listOf(await api.get('/api/workouts', query: {'limit': limit}), Workout.fromJson);

  Future<Workout> workout(String id) async => Workout.fromJson(asJson(await api.get('/api/workouts/$id')));

  Future<Workout> saveSets(String workoutId, List<WorkoutSet> sets) async => Workout.fromJson(
        asJson(await api.put('/api/workouts/$workoutId/sets', body: {'sets': sets.map((s) => s.toPut()).toList()})),
      );

  Future<Workout> finish(String workoutId) async =>
      Workout.fromJson(asJson(await api.post('/api/workouts/$workoutId/finish')));

  Future<ExerciseHistory> history(String exerciseId) async =>
      ExerciseHistory.fromJson(asJson(await api.get('/api/exercises/$exerciseId/history')));
}

/// Dieta, registro de comidas y foto del plato.
class FoodRepository {
  FoodRepository(this.api);
  final ApiClient api;

  Future<List<ExchangeGroup>> exchangeGroups() async => listOf(
        await api.get('/api/exchange-groups'),
        (g) => ExchangeGroup(key: str(g['key']) ?? '', name: str(g['name']) ?? ''),
      );

  Future<List<Food>> searchFoods(String q, {int limit = 30}) async =>
      listOf(await api.get('/api/foods', query: {'q': q, 'limit': limit}), Food.fromJson);

  Future<FoodDay> day(String date) async => FoodDay.fromJson(asJson(await api.get('/api/food-logs', query: {'date': date})));

  Future<FoodLog> log({required String date, required String mealName, required String foodId, required double grams}) async =>
      FoodLog.fromJson(
        asJson(
          await api.post('/api/food-logs', body: {'date': date, 'mealName': mealName, 'foodId': foodId, 'grams': grams}),
        ),
      );

  Future<void> deleteLog(String id) => api.delete('/api/food-logs/$id');

  Future<PhotoAnalysis> analyzePhoto(UploadImage image, String mealName) async {
    final form = FormData.fromMap({'image': image.toMultipart(), 'mealName': mealName});
    return PhotoAnalysis.fromJson(asJson(await api.postMultipart('/api/food-photos', form)));
  }

  Future<PhotoConfirmation> confirmPhoto(
    String photoId, {
    required String foodId,
    required double portionFactor,
    required String mealName,
  }) async =>
      PhotoConfirmation.fromJson(
        asJson(
          await api.post(
            '/api/food-photos/$photoId/confirm',
            body: {'foodId': foodId, 'portionFactor': portionFactor, 'mealName': mealName},
          ),
        ),
      );
}

/// Check-ins, progreso y mensajes.
class TrackingRepository {
  TrackingRepository(this.api);
  final ApiClient api;

  Future<List<Checkin>> checkins() async => listOf(await api.get('/api/checkins'), Checkin.fromJson);

  Future<Checkin> createCheckin(CheckinInput input, List<UploadImage> photos) async {
    final form = FormData();
    form.fields.add(MapEntry('data', jsonEncode(input.toJson())));
    for (final p in photos.take(3)) {
      form.files.add(MapEntry('photos', p.toMultipart()));
    }
    return Checkin.fromJson(asJson(await api.postMultipart('/api/checkins', form)));
  }

  Future<Progress> progress() async => Progress.fromJson(asJson(await api.get('/api/progress')));

  Future<List<Message>> messages(String clientId, {String? after}) async =>
      listOf(await api.get('/api/threads/$clientId/messages', query: {'after': after}), Message.fromJson);

  /// Una página del hilo (cronológica). [cursor] pide la anterior; `next` es null al llegar al inicio.
  Future<({List<Message> items, String? next})> messagesPage(String clientId, {String? cursor, int limit = 40}) async {
    final res = await api.getRaw('/api/threads/$clientId/messages', query: {'cursor': cursor, 'limit': limit});
    final next = res.headers.value('x-next-cursor');
    return (items: listOf(res.data, Message.fromJson), next: (next == null || next.isEmpty) ? null : next);
  }

  /// Texto, hasta 3 fotos, o ambos.
  Future<Message> send(String clientId, String body, {List<UploadImage> photos = const []}) async {
    if (photos.isEmpty) {
      return Message.fromJson(asJson(await api.post('/api/threads/$clientId/messages', body: {'body': body})));
    }
    final form = FormData()..fields.add(MapEntry('body', body));
    for (final p in photos.take(3)) {
      form.files.add(MapEntry('photos', p.toMultipart()));
    }
    return Message.fromJson(asJson(await api.postMultipart('/api/threads/$clientId/messages', form)));
  }

  /// Flujo SSE del hilo.
  Future<Stream<SseEvent>> threadStream(String clientId, {String? lastEventId, CancelToken? cancel}) =>
      api.openSse('/api/threads/$clientId/stream', lastEventId: lastEventId, cancel: cancel);

  Future<void> markRead(String clientId) => api.post('/api/threads/$clientId/read');
}

/// Avisos: bandeja, preferencias y el token del teléfono para el push.
class NotificationsRepository {
  NotificationsRepository(this.api);
  final ApiClient api;

  Future<NotificationPage> page({String? cursor, int limit = 30, bool unread = false}) async => NotificationPage.fromJson(
        asJson(await api.get('/api/notifications', query: {'limit': limit, 'cursor': ?cursor, if (unread) 'unread': 'true'})),
      );

  /// Sin [ids]: todos. Devuelve cuántos quedan sin leer.
  Future<int> markRead([List<String>? ids]) async =>
      toInt(asJson(await api.post('/api/notifications/read', body: {'ids': ?ids}))['unreadCount']) ?? 0;

  Future<NotificationPrefs> prefs() async => NotificationPrefs.fromJson(asJson(await api.get('/api/me/notification-prefs')));

  Future<NotificationPrefs> savePrefs(NotificationPrefs p) async =>
      NotificationPrefs.fromJson(asJson(await api.put('/api/me/notification-prefs', body: p.toJson())));

  Future<void> registerDevice(String token) => api.post('/api/devices', body: {'token': token, 'platform': 'android'});

  Future<void> removeDevice(String token) => api.delete('/api/devices/${Uri.encodeComponent(token)}');

  Future<Stream<SseEvent>> stream({CancelToken? cancel}) => api.openSse('/api/notifications/stream', cancel: cancel);
}
