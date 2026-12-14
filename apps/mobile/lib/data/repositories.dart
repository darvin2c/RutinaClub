import 'dart:convert';

import 'package:dio/dio.dart';

import '../core/api/api_client.dart';
import '../models/account.dart';
import '../models/diet.dart';
import '../models/json.dart';
import '../models/notification.dart';
import '../models/org.dart';
import '../models/profile.dart';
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

/// Al aceptar una invitación.
typedef Joined = ({Org org, bool profileQuestions});

/// Una invitación por enlace recién creada: el enlace y el texto listo para WhatsApp.
typedef LinkInvitation = ({String link, String whatsappText});

/// Una invitación que todavía nadie aceptó (`GET /api/invitations`): por enlace (WhatsApp) o por correo.
class PendingInvitation {
  const PendingInvitation({
    required this.id,
    required this.channel,
    required this.role,
    required this.expiresAt,
    this.name,
    this.phone,
    this.email,
    this.invitedByName = '',
  });

  factory PendingInvitation.fromJson(Json j) => PendingInvitation(
    id: str(j['id']) ?? '',
    channel: str(j['channel']) ?? 'link',
    role: str(j['role']) ?? 'client',
    expiresAt: DateTime.tryParse(str(j['expiresAt']) ?? '')?.toLocal() ?? DateTime.now(),
    name: str(j['name']),
    phone: str(j['phone']),
    email: str(j['email']),
    invitedByName: str(asJson(j['invitedBy'])['name']) ?? '',
  );

  final String id;

  /// `link` (por WhatsApp o copiando el enlace) o `email`.
  final String channel;
  final String role;
  final DateTime expiresAt;
  final String? name;
  final String? phone;
  final String? email;
  final String invitedByName;

  bool get byLink => channel == 'link';

  /// Cómo se la nombra: su nombre, o el correo si no lo tiene.
  String get who => (name ?? '').trim().isNotEmpty ? name!.trim() : (email ?? 'Sin nombre');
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

  Future<PublicInvitation> invitationByCode(String code) async => PublicInvitation.fromJson(
        asJson(await api.get('/api/public/invitations/by-code/${Uri.encodeComponent(code)}')),
      );

  /// Las invitaciones por correo que esperan a esta cuenta (para aceptarlas sin abrir el correo).
  Future<List<PublicInvitation>> myInvitations() async =>
      listOf(await api.get('/api/me/invitations'), PublicInvitation.fromJson);

  Future<PublicInvitation> invitationOf(InviteRef ref) => ref.isLink ? invitationByCode(ref.code!) : invitation(ref.id!);

  /// Invita por enlace a un cliente del espacio activo (docs/API-IA.md §2.4). [phone] es opcional.
  Future<LinkInvitation> createLinkInvitation({required String name, String? phone}) async {
    final res = asJson(
      await api.post('/api/invitations', body: {'channel': 'link', 'role': 'client', 'name': name, 'phone': ?phone}),
    );
    return (link: res['link'] as String, whatsappText: res['whatsappText'] as String);
  }

  /// Las invitaciones sin aceptar del espacio activo (el dueño o un admin ve todas; los demás, las suyas).
  Future<List<PendingInvitation>> pendingInvitations() async =>
      listOf(await api.get('/api/invitations'), PendingInvitation.fromJson);

  /// La cancela: el enlace deja de servir.
  Future<void> cancelInvitation(String id) async => api.delete('/api/invitations/${Uri.encodeComponent(id)}');

  /// La reenvía con 7 días más. Por enlace trae un código nuevo (el enlace viejo deja de servir) y el mensaje para
  /// WhatsApp; por correo, la API vuelve a mandar el correo y no hay nada que compartir (`null`).
  Future<LinkInvitation?> resendInvitation(String id) async {
    final res = asJson(await api.post('/api/invitations/${Uri.encodeComponent(id)}/resend'));
    final text = res['whatsappText'];
    return text is String ? (link: res['link'] as String, whatsappText: text) : null;
  }

  /// Acepta y devuelve el espacio. [Joined.profileQuestions]: el cliente responde su ficha al entrar.
  Future<Joined> acceptInvitation(InviteRef ref) async {
    final res = asJson(
      await api.post(
        ref.isLink
            ? '/api/invitations/by-code/${Uri.encodeComponent(ref.code!)}/accept'
            : '/api/invitations/${Uri.encodeComponent(ref.id!)}/accept',
      ),
    );
    return (org: Org.fromJson(asJson(res['org'])), profileQuestions: res['profileQuestions'] == true);
  }

  /// «Soy entrenador o nutricionista»: su espacio, donde es dueño. [disciplines]: `training`, `nutrition`.
  Future<Org> onboardProfessional({
    required String spaceName,
    required List<String> disciplines,
    String? brandColor,
  }) async => Org.fromJson(
        asJson(
          asJson(
            await api.post('/api/onboarding/professional', body: {
              'spaceName': spaceName,
              'disciplines': disciplines,
              'brandColor': ?brandColor,
            }),
          )['org'],
        ),
      );

  /// «Tengo un gym»: su nombre y distrito.
  Future<Org> onboardGym({required String name, required String district, String? brandColor}) async =>
      Org.fromJson(
        asJson(
          asJson(
            await api.post('/api/onboarding/gym', body: {'name': name, 'district': district, 'brandColor': ?brandColor}),
          )['org'],
        ),
      );

  /// «Quiero entrenar por mi cuenta»: crea su espacio personal con el filtro de salud. La ficha ya se
  /// guardó paso a paso con [saveAnswers].
  Future<Clearance> onboardDirect(Map<String, bool> parq) async => Clearance.fromJson(
        asJson(asJson(await api.post('/api/onboarding/direct', body: {'profile': <String, Object>{}, 'parq': parq}))['clearance']),
      );

  /// Las preguntas de la ficha: `invited` (cliente de un profesional) o `direct` (por su cuenta).
  Future<List<ProfileStep>> profileQuestions(String context) async =>
      listOf(await api.get('/api/me/profile/questions', query: {'context': context}), ProfileStep.fromJson);

  Future<void> saveAnswers(String stepKey, Map<String, Object?> answers) async =>
      api.put('/api/me/profile/answers', body: {'stepKey': stepKey, 'answers': answers});

  /// Confirma que tiene el visto bueno de un médico para entrenar solo con la IA.
  Future<Clearance> attestClearance() async =>
      Clearance.fromJson(asJson(await api.post('/api/me/clearance/attest', body: {'confirm': true})));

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

  /// Guardar series. Con [replace] (al corregir uno terminado), las que no van se borran.
  Future<Workout> saveSets(String workoutId, List<WorkoutSet> sets, {bool replace = false}) async => Workout.fromJson(
        asJson(
          await api.put(
            '/api/workouts/$workoutId/sets',
            body: {'sets': sets.map((s) => s.toPut()).toList(), if (replace) 'replace': true},
          ),
        ),
      );

  Future<void> deleteWorkout(String workoutId) => api.delete('/api/workouts/$workoutId');

  Future<Workout> finish(String workoutId) async =>
      Workout.fromJson(asJson(await api.post('/api/workouts/$workoutId/finish')));

  Future<ExerciseHistory> history(String exerciseId) async =>
      ExerciseHistory.fromJson(asJson(await api.get('/api/exercises/$exerciseId/history')));

  /// Los pedidos de cambio del cliente (los de hoy, para la tarjeta de Hoy).
  Future<List<ChangeRequest>> changeRequests() async =>
      listOf(await api.get('/api/me/change-requests'), ChangeRequest.fromJson);

  /// Pide un cambio para hoy. 429 con 3 abiertos; 400 sin rutina (que escriba por el chat).
  Future<ChangeRequest> requestChange({required String kind, required String text}) async =>
      ChangeRequest.fromJson(asJson(await api.post('/api/me/change-requests', body: {'kind': kind, 'text': text})));

  Future<ChangeRequest> cancelChange(String id) async =>
      ChangeRequest.fromJson(asJson(await api.post('/api/me/change-requests/$id/cancel')));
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

  /// Corregir lo registrado: los gramos y la comida (la API recalcula los macros desde la tabla).
  Future<FoodLog> updateLog(String id, {double? grams, String? mealName}) async => FoodLog.fromJson(
        asJson(await api.patch('/api/food-logs/$id', body: {'grams': ?grams, 'mealName': ?mealName})),
      );

  /// Un alimento de la tabla (para corregir lo registrado con sus porciones).
  Future<Food> food(String id) async => Food.fromJson(asJson(await api.get('/api/foods/$id')));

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

  /// Corregir un check-in propio: [data] con lo que cambia (`null` borra el dato) y `keepPhotos`; las [photos]
  /// nuevas van por multipart.
  Future<Checkin> updateCheckin(String id, Json data, List<UploadImage> photos) async {
    if (photos.isEmpty) return Checkin.fromJson(asJson(await api.patch('/api/checkins/$id', body: data)));
    final form = FormData();
    form.fields.add(MapEntry('data', jsonEncode(data)));
    for (final p in photos.take(3)) {
      form.files.add(MapEntry('photos', p.toMultipart()));
    }
    return Checkin.fromJson(asJson(await api.patchMultipart('/api/checkins/$id', form)));
  }

  Future<void> deleteCheckin(String id) => api.delete('/api/checkins/$id');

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
