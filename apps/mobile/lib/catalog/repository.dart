import 'package:dio/dio.dart';

import '../core/api/api_client.dart';
import '../models/json.dart';
import '../pro/ai_thread.dart';
import '../pro/api_ai.dart' show aiEventStream;
import 'models.dart';

/// El catálogo de profesionales, contratar y puntuar (docs/API-IA.md §9), del lado del cliente y
/// del profesional. Sin precios.
abstract interface class CatalogRepository {
  Future<CatalogPage<ProCard>> search(CatalogQuery query, {String? cursor});
  Future<ProProfile> professional(String userId);
  Future<CatalogPage<Review>> reviews(String userId, {String? cursor});

  /// Pide entrenar con alguien. 409 si ya tiene una solicitud pendiente.
  Future<HireRequest> hire(String userId, {required String message, required bool shareHistory});
  Future<List<HireRequest>> myRequests();
  Future<void> cancelRequest(String requestId);

  /// El hilo corto de la solicitud mientras está pendiente ([asPro]: el profesional).
  Future<List<HireMessage>> requestMessages(String requestId, {bool asPro = false});
  Future<HireMessage> sendRequestMessage(String requestId, String body, {bool asPro = false});

  Future<List<Reviewable>> reviewable();

  /// Puntúa (o reemplaza la anterior). Con texto puede quedar `held` mientras se revisa.
  Future<Review> review(String userId, {required int stars, List<String> tags, String? comment});
  Future<Review> reply(String reviewId, String text);
  Future<void> report(String reviewId, {required String reason, String? note});

  /// El perfil público del profesional (null si nunca lo creó).
  Future<ProProfile?> myProfile();
  Future<ProProfile> saveProfile(ProProfile profile);

  /// Las solicitudes que le llegan al profesional en el espacio activo.
  Future<List<HireRequest>> incoming();

  /// Acepta: el cliente entra a su espacio con su historial (§9.5). Devuelve su id.
  Future<String> accept(String requestId);
  Future<HireRequest> reject(String requestId, {String? reason});
}

/// "Mi plan" (§10.2): conteo de usuarios, sin montos.
abstract interface class BillingRepository {
  Future<BillingSummary> summary({String? month});
  Future<CatalogPage<BillingUser>> users({String? month, String? cursor});
}

/// El entrenador IA del usuario directo (§8.2): su único hilo `coach`. No usa `/api/ai/*`.
abstract interface class CoachRepository {
  Future<CoachState> state();
  Future<List<AiMsg>> messages();

  /// La respuesta llega por [watch].
  Future<({AiMsg message, String? runId})> send(String body);
  Stream<AiThreadEvent> watch();

  /// Arma la rutina y la dieta iniciales; los pasos llegan por [watch].
  Future<({String threadId, String runId})> generatePlan();
  Future<Subscription> subscription();
  Future<Subscription> startTrial();

  /// Marca resuelta una señal de riesgo: lo pausado vuelve con una serie menos.
  Future<void> resolveInjury(String injuryId);
}

String? _next(Response<dynamic> r) => r.headers.value('x-next-cursor');

class ApiCatalogRepository implements CatalogRepository {
  ApiCatalogRepository(this.api);
  final ApiClient api;

  Future<Response<dynamic>> _raw(String path, Map<String, dynamic> query) async {
    try {
      return await api.dio.get<dynamic>(path, queryParameters: {
        for (final e in query.entries)
          if (e.value != null) e.key: e.value,
      });
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  @override
  Future<CatalogPage<ProCard>> search(CatalogQuery query, {String? cursor}) async {
    final r = await _raw('/api/catalog/professionals', {...query.toQuery(), 'limit': 20, 'cursor': cursor});
    return CatalogPage([for (final j in listOfJson(r.data)) ProCard.fromJson(j)], nextCursor: _next(r));
  }

  @override
  Future<ProProfile> professional(String userId) async =>
      ProProfile.fromJson(asJson(await api.get('/api/catalog/professionals/$userId')));

  @override
  Future<CatalogPage<Review>> reviews(String userId, {String? cursor}) async {
    final r = await _raw('/api/catalog/professionals/$userId/reviews', {'cursor': cursor});
    return CatalogPage([for (final j in listOfJson(r.data)) Review.fromJson(j)], nextCursor: _next(r));
  }

  @override
  Future<HireRequest> hire(String userId, {required String message, required bool shareHistory}) async => HireRequest.fromJson(
    asJson(await api.post('/api/catalog/professionals/$userId/requests', body: {'message': message, 'shareHistory': shareHistory})),
  );

  @override
  Future<List<HireRequest>> myRequests() async => [
    for (final j in listOfJson(await api.get('/api/me/hire-requests'))) HireRequest.fromJson(j),
  ];

  @override
  Future<void> cancelRequest(String requestId) => api.post('/api/me/hire-requests/$requestId/cancel');

  String _messages(String id, bool asPro) => asPro ? '/api/hire-requests/$id/messages' : '/api/me/hire-requests/$id/messages';

  @override
  Future<List<HireMessage>> requestMessages(String requestId, {bool asPro = false}) async => [
    for (final j in listOfJson(await api.get(_messages(requestId, asPro)))) HireMessage.fromJson(j),
  ];

  @override
  Future<HireMessage> sendRequestMessage(String requestId, String body, {bool asPro = false}) async =>
      HireMessage.fromJson(asJson(await api.post(_messages(requestId, asPro), body: {'body': body})));

  @override
  Future<List<Reviewable>> reviewable() async => [
    for (final j in listOfJson(await api.get('/api/me/reviewable'))) Reviewable.fromJson(j),
  ];

  @override
  Future<Review> review(String userId, {required int stars, List<String> tags = const [], String? comment}) async => Review.fromJson(
    asJson(
      await api.post(
        '/api/catalog/professionals/$userId/reviews',
        body: {'stars': stars, 'tags': tags, if (comment != null && comment.trim().isNotEmpty) 'comment': comment.trim()},
      ),
    ),
  );

  @override
  Future<Review> reply(String reviewId, String text) async =>
      Review.fromJson(asJson(await api.post('/api/reviews/$reviewId/reply', body: {'text': text})));

  @override
  Future<void> report(String reviewId, {required String reason, String? note}) =>
      api.post('/api/reviews/$reviewId/report', body: {'reason': reason, 'note': ?note});

  @override
  Future<ProProfile?> myProfile() async {
    final j = await api.get('/api/me/pro-profile');
    return j is Map ? ProProfile.fromJson(asJson(j)) : null;
  }

  @override
  Future<ProProfile> saveProfile(ProProfile profile) async =>
      ProProfile.fromJson(asJson(await api.put('/api/me/pro-profile', body: profile.toJson())));

  @override
  Future<List<HireRequest>> incoming() async => [
    for (final j in listOfJson(await api.get('/api/hire-requests', query: {'status': 'pending'}))) HireRequest.fromJson(j),
  ];

  @override
  Future<String> accept(String requestId) async =>
      str(asJson(asJson(await api.post('/api/hire-requests/$requestId/accept'))['client'])['id']) ?? '';

  @override
  Future<HireRequest> reject(String requestId, {String? reason}) async =>
      HireRequest.fromJson(asJson(await api.post('/api/hire-requests/$requestId/reject', body: {'reason': ?reason})));
}

class ApiBillingRepository implements BillingRepository {
  ApiBillingRepository(this.api);
  final ApiClient api;

  @override
  Future<BillingSummary> summary({String? month}) async =>
      BillingSummary.fromJson(asJson(await api.get('/api/billing/summary', query: {'month': month})));

  @override
  Future<CatalogPage<BillingUser>> users({String? month, String? cursor}) async {
    try {
      final r = await api.dio.get<dynamic>('/api/billing/users', queryParameters: {'month': ?month, 'cursor': ?cursor});
      return CatalogPage([for (final j in listOfJson(r.data)) BillingUser.fromJson(j)], nextCursor: _next(r));
    } catch (e) {
      throw ApiException.from(e);
    }
  }
}

class ApiCoachRepository implements CoachRepository {
  ApiCoachRepository(this.api);
  final ApiClient api;

  @override
  Future<CoachState> state() async => CoachState.fromJson(asJson(await api.get('/api/me/coach')));

  @override
  Future<List<AiMsg>> messages() async => [
    for (final j in listOfJson(await api.get('/api/me/coach/messages'))) AiMsg.fromJson(j),
  ];

  @override
  Future<({AiMsg message, String? runId})> send(String body) async {
    final j = asJson(await api.post('/api/me/coach/messages', body: {'body': body}));
    return (message: AiMsg.fromJson(asJson(j['message'])), runId: str(j['runId']));
  }

  @override
  Stream<AiThreadEvent> watch() => aiEventStream(api, '/api/me/coach/stream');

  @override
  Future<({String threadId, String runId})> generatePlan() async {
    final j = asJson(await api.post('/api/me/coach/plan'));
    return (threadId: str(j['threadId']) ?? '', runId: str(j['runId']) ?? '');
  }

  @override
  Future<Subscription> subscription() async => Subscription.fromJson(asJson(await api.get('/api/me/subscription')));

  @override
  Future<Subscription> startTrial() async => Subscription.fromJson(asJson(await api.post('/api/me/subscription/trial')));

  @override
  Future<void> resolveInjury(String injuryId) => api.patch('/api/me/injuries/$injuryId', body: {'status': 'resuelta'});
}
