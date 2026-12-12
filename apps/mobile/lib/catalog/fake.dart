// Datos de muestra de la fase 4, con la forma exacta del contrato (docs/API-IA.md §8–§10): todo
// pasa por los mismos `fromJson` que la API real. Solo se usan en pruebas y con
// `--dart-define=DEMO_FASE4=true`; una cuenta real nunca ve profesionales inventados.

import 'dart:async';

import 'package:clock/clock.dart';

import '../core/api/api_client.dart';
import '../models/json.dart';
import '../pro/ai_thread.dart';
import 'models.dart';
import 'repository.dart';

const demoFase4 = bool.fromEnvironment('DEMO_FASE4');

Json _stats(double? rating, int reviews, int active, int? response, int? compliance) => {
  'rating': rating,
  'reviewsCount': reviews,
  'activeClients': active,
  'responseMedianMinutes': response,
  'compliancePct': compliance,
  'computedAt': '2026-12-11T03:00:00Z',
};

final List<Json> demoPros = [
  {
    'userId': 'karla',
    'title': 'Entrenadora',
    'displayName': 'Karla Mendoza',
    'initials': 'KM',
    'color': '#D81B60',
    'headline': 'Vuelve a entrenar sin dolor de rodilla ni espalda',
    'specialties': ['rodilla_espalda', 'bajar_grasa', 'principiantes'],
    'modality': ['presencial', 'online'],
    'districts': ['Surco'],
    'stats': _stats(4.9, 38, 31, 60, 81),
    'distanceKm': 0.8,
    'visible': true,
    'disciplines': ['training'],
    'bio': '8 años entrenando. Trabajo con gente que vuelve a entrenar después de una molestia de rodilla o de espalda, y con quienes quieren bajar grasa sin dejar la fuerza.',
    'goals': ['bajar_grasa', 'rehabilitacion'],
    'languages': ['es'],
    'acceptsClients': true,
    'hireOrgId': 'org-karla',
    'orgs': [
      {'id': 'org-karla', 'name': 'Coach Karla', 'kind': 'trainer'},
      {'id': 'gym-titan', 'name': 'Gym Titan', 'kind': 'gym'},
    ],
  },
  {
    'userId': 'valeria',
    'title': 'Nutricionista',
    'displayName': 'Valeria Torres',
    'initials': 'VT',
    'color': '#2E7D32',
    'headline': 'Bajar grasa comiendo lo de casa',
    'specialties': ['bajar_grasa', 'sin_lactosa'],
    'modality': ['online'],
    'districts': ['Miraflores'],
    'stats': _stats(4.8, 52, 44, 180, 77),
    'distanceKm': null,
    'disciplines': ['nutrition'],
    'bio': 'Nutricionista colegiada. Armo dietas que se cocinan en casa o se llevan en táper, sin pesar cada gramo.',
    'goals': ['bajar_grasa'],
    'acceptsClients': true,
    'hireOrgId': 'gym-titan',
    'orgs': [
      {'id': 'gym-titan', 'name': 'Gym Titan', 'kind': 'gym'},
    ],
  },
  {
    'userId': 'diego',
    'title': 'Entrenador',
    'displayName': 'Diego Ramos',
    'initials': 'DR',
    'color': '#1E5BD8',
    'headline': 'Fuerza desde cero, con técnica',
    'specialties': ['fuerza', 'ganar_musculo'],
    'modality': ['presencial'],
    'districts': ['Surco'],
    'stats': _stats(4.6, 21, 18, 120, 74),
    'distanceKm': 1.6,
    'disciplines': ['training'],
    'bio': 'Fuerza y ganar músculo con buena técnica. Planes de 3 a 5 días.',
    'goals': ['ganar_musculo', 'rendimiento'],
    'acceptsClients': true,
    'hireOrgId': 'gym-titan',
    'orgs': [
      {'id': 'gym-titan', 'name': 'Gym Titan', 'kind': 'gym'},
    ],
  },
  {
    'userId': 'rocio',
    'title': 'Entrenadora y fisioterapeuta',
    'displayName': 'Rocío Paredes',
    'initials': 'RP',
    'color': '#7B3FC4',
    'headline': 'Vuelve al ejercicio después de una lesión',
    'specialties': ['rodilla_espalda', 'adultos_mayores'],
    'modality': ['presencial', 'online'],
    'districts': ['San Borja'],
    'stats': _stats(4.7, 12, 9, 240, null),
    'distanceKm': 3.1,
    'disciplines': ['training'],
    'bio': 'Fisioterapeuta y entrenadora. Vuelta al ejercicio después de una lesión, a tu ritmo.',
    'goals': ['rehabilitacion'],
    'acceptsClients': true,
    'hireOrgId': 'org-rocio',
    'orgs': [
      {'id': 'org-rocio', 'name': 'Rocío Paredes', 'kind': 'trainer'},
    ],
  },
  {
    'userId': 'martin',
    'displayName': 'Martín Salas',
    'initials': 'MS',
    'color': '#C2410C',
    'headline': 'Tu primer mes de gym, sin perderte',
    'specialties': ['principiantes', 'bajar_grasa'],
    'modality': ['online'],
    'districts': <String>[],
    'stats': _stats(null, 0, 1, null, null),
    'distanceKm': null,
    'disciplines': ['training'],
    'bio': 'Recién empiezo en Rutina Club. Rutinas cortas para quien entrena en casa.',
    'goals': ['bajar_grasa'],
    'acceptsClients': true,
    'hireOrgId': 'org-martin',
    'orgs': [
      {'id': 'org-martin', 'name': 'Martín Salas', 'kind': 'trainer'},
    ],
  },
];

final List<Json> demoReviews = [
  {
    'id': 'rv1',
    'author': {'displayName': 'Lucía F.'},
    'stars': 5,
    'tags': ['planes_a_medida'],
    'comment': 'Cuando me dolió la rodilla me cambió el plan el mismo día. Ya bajé 2 kg sin dejar de entrenar.',
    'reply': null,
    'status': 'published',
    'createdAt': '2026-12-02T15:00:00Z',
    'editedAt': null,
  },
  {
    'id': 'rv2',
    'author': {'displayName': 'Jorge V.'},
    'stars': 5,
    'tags': ['responde_rapido', 'explica_bien'],
    'comment': 'Responde rápido y explica por qué hace cada cambio.',
    'reply': {'text': '¡Gracias, Jorge! A seguir con la fuerza.', 'at': '2026-11-26T18:00:00Z'},
    'status': 'published',
    'createdAt': '2026-11-25T12:00:00Z',
    'editedAt': null,
  },
  {
    'id': 'rv3',
    'author': {'displayName': 'Milagros C.'},
    'stars': 4,
    'tags': ['me_motiva'],
    'comment': 'Me motiva mucho. A veces tarda un poco en contestar los domingos.',
    'reply': null,
    'status': 'published',
    'createdAt': '2026-11-18T12:00:00Z',
    'editedAt': null,
  },
];

Json _andrea(String status) => {
  'id': 'hr-andrea',
  'from': {'id': 'andrea', 'name': 'Andrea Quispe', 'initials': 'AQ', 'district': 'Surco'},
  'to': {'userId': 'karla', 'name': 'Karla Mendoza'},
  'status': status,
  'message': 'Hola Karla, me duele la rodilla al bajar escaleras y quiero seguir entrenando bien.',
  'shareHistory': true,
  'snapshot': {
    'profile': {
      'goal': 'bajar_grasa',
      'level': 'principiante',
      'equipment': {
        'places': ['casa'],
        'items': ['mancuernas', 'banda'],
        'notes': null,
      },
      'daysPerWeek': 3,
      'sessionMinutes': 40,
      'allergies': <String>[],
      'intolerances': ['lactosa'],
    },
    'riskSignals': [
      {
        'id': 'rs1',
        'kind': 'dolor',
        'joint': 'rodilla',
        'detail': 'Dolor en la rodilla derecha al bajar escaleras desde el 6 de diciembre. Su app pausó la sentadilla y la zancada.',
        'source': {'type': 'coach', 'refId': null, 'quote': 'Me duele la rodilla derecha al bajar escaleras'},
        'openedAt': '2026-12-06T10:00:00-05:00',
        'closedAt': null,
        'closedBy': null,
      },
    ],
    'sessions': 14,
    'compliancePct': 82,
    'plan': [
      {'kind': 'routine', 'id': 'r1', 'version': 3, 'name': 'Cuerpo completo · 3 días'},
    ],
  },
  'searchedFor': {'goal': 'bajar_grasa', 'joint': 'rodilla', 'district': 'Surco'},
  'aiRecommended': true,
  'aiSummary': 'Andrea entrena por su cuenta hace 6 semanas en Surco. Su entrenador IA le recomendó un profesional por la rodilla. Esto trae de su ficha:',
  'createdAt': '2026-12-11T09:59:00-05:00',
  'expiresAt': '2026-12-18T09:59:00-05:00',
  'decidedAt': null,
  'rejectReason': null,
};

/// El catálogo de muestra: búsqueda real sobre los datos de arriba, solicitudes y reseñas en memoria.
class FakeCatalogRepository implements CatalogRepository {
  FakeCatalogRepository({this.pace = const Duration(milliseconds: 350), this.me = 'andrea'});
  final Duration pace;

  /// Quién usa la app de muestra (para el hilo de la solicitud).
  final String me;

  final _mine = <Json>[];
  final _incoming = <Json>[_andrea('pending')];
  final _thread = <String, List<Json>>{};
  final _reviews = <String, List<Json>>{'karla': [...demoReviews]};
  Json? _profile;
  var _seq = 0;

  Future<void> _wait([int n = 1]) => pace == Duration.zero ? Future<void>.value() : Future<void>.delayed(pace * n);

  bool _matches(Json p, CatalogQuery q) {
    final words = q.q.toLowerCase().split(RegExp(r'[\s,]+')).where((w) => w.length > 2);
    final text = [
      p['displayName'],
      p['title'],
      p['headline'],
      p['bio'],
      ...strings(p['specialties']).map(specialtyLabel),
      ...strings(p['districts']),
    ].join(' ').toLowerCase();
    if (q.q.trim().isNotEmpty && !words.any(text.contains)) return false;
    final specs = strings(p['specialties']);
    final goals = strings(p['goals']);
    if (q.goal != null && !goals.contains(q.goal) && !specs.contains(q.goal)) return false;
    if (q.joint != null && !specs.contains('rodilla_espalda') && !goals.contains('rehabilitacion')) return false;
    if (q.modality != null && !strings(p['modality']).contains(q.modality)) return false;
    if (q.specialty != null && !specs.contains(q.specialty)) return false;
    // Como la API: sin reseñas no hay puntuación, y el filtro los deja fuera.
    final rating = (asJson(p['stats'])['rating'] as num?)?.toDouble();
    if (q.minRating != null && (rating ?? 0) < q.minRating!) return false;
    if (q.district != null && !strings(p['districts']).contains(q.district) && !strings(p['modality']).contains('online')) return false;
    return p['acceptsClients'] != false;
  }

  @override
  Future<CatalogPage<ProCard>> search(CatalogQuery query, {String? cursor}) async {
    await _wait();
    return CatalogPage([for (final p in demoPros) if (_matches(p, query)) ProCard.fromJson(p)]);
  }

  @override
  Future<ProProfile> professional(String userId) async {
    await _wait();
    final p = demoPros.firstWhere((p) => p['userId'] == userId, orElse: () => throw const ApiException('not_found', 'Ya no está en el catálogo.', status: 404));
    return ProProfile.fromJson({...p, 'reviews': (_reviews[userId] ?? const []).take(3).toList()});
  }

  @override
  Future<CatalogPage<Review>> reviews(String userId, {String? cursor}) async {
    await _wait();
    return CatalogPage([for (final r in _reviews[userId] ?? const <Json>[]) Review.fromJson(r)]);
  }

  @override
  Future<HireRequest> hire(String userId, {required String message, required bool shareHistory}) async {
    await _wait(2);
    if (_mine.any((r) => r['status'] == 'pending')) {
      throw const ApiException('conflict', 'Ya tienes una solicitud pendiente.', status: 409, reason: 'PENDING_REQUEST');
    }
    final p = demoPros.firstWhere((p) => p['userId'] == userId);
    final now = clock.now();
    final j = {
      ..._andrea('pending'),
      'id': 'hr-${++_seq}',
      'to': {'userId': userId, 'name': p['displayName']},
      'message': message,
      'shareHistory': shareHistory,
      'createdAt': now.toIso8601String(),
      'expiresAt': now.add(const Duration(days: 7)).toIso8601String(),
    };
    _mine.insert(0, j);
    return HireRequest.fromJson(j);
  }

  @override
  Future<List<HireRequest>> myRequests() async {
    await _wait();
    return [for (final j in _mine) HireRequest.fromJson(j)];
  }

  @override
  Future<void> cancelRequest(String requestId) async {
    await _wait();
    for (final j in _mine) {
      if (j['id'] == requestId) j['status'] = 'canceled';
    }
  }

  @override
  Future<List<HireMessage>> requestMessages(String requestId, {bool asPro = false}) async {
    await _wait();
    return [for (final m in _thread[requestId] ?? const <Json>[]) HireMessage.fromJson(m)];
  }

  @override
  Future<HireMessage> sendRequestMessage(String requestId, String body, {bool asPro = false}) async {
    await _wait();
    final m = {
      'id': 'hm-${++_seq}',
      'author': asPro ? {'id': 'karla', 'name': 'Karla Mendoza'} : {'id': me, 'name': 'Andrea Quispe'},
      'body': body,
      'createdAt': clock.now().toIso8601String(),
    };
    (_thread[requestId] ??= []).add(m);
    return HireMessage.fromJson(m);
  }

  @override
  Future<List<Reviewable>> reviewable() async {
    await _wait();
    final mine = (_reviews['karla'] ?? const <Json>[]).where((r) => asJson(r['author'])['displayName'] == 'Andrea Q.').firstOrNull;
    return [
      Reviewable.fromJson({
        'professional': {'userId': 'karla', 'name': 'Karla Mendoza'},
        'weeksTogether': 4,
        'existing': mine,
        'canWriteAt': mine == null ? null : clock.now().add(const Duration(days: 30)).toIso8601String(),
        'prompt': mine == null,
      }),
    ];
  }

  @override
  Future<Review> review(String userId, {required int stars, List<String> tags = const [], String? comment}) async {
    await _wait(2);
    final list = _reviews[userId] ??= [];
    list.removeWhere((r) => asJson(r['author'])['displayName'] == 'Andrea Q.');
    final j = {
      'id': 'rv-${++_seq}',
      'author': {'displayName': 'Andrea Q.'},
      'stars': stars,
      'tags': tags,
      'comment': (comment?.trim().isEmpty ?? true) ? null : comment!.trim(),
      'reply': null,
      // Con texto pasa por la moderación (Jev); en la muestra, publicada.
      'status': 'published',
      'createdAt': clock.now().toIso8601String(),
      'editedAt': null,
    };
    list.insert(0, j);
    return Review.fromJson(j);
  }

  @override
  Future<Review> reply(String reviewId, String text) async {
    await _wait();
    for (final list in _reviews.values) {
      for (final r in list) {
        if (r['id'] == reviewId) {
          r['reply'] = {'text': text, 'at': clock.now().toIso8601String()};
          return Review.fromJson(r);
        }
      }
    }
    throw const ApiException('not_found', 'Esa reseña ya no está.', status: 404);
  }

  @override
  Future<void> report(String reviewId, {required String reason, String? note}) => _wait();

  @override
  Future<ProProfile?> myProfile() async {
    await _wait();
    return _profile == null ? null : ProProfile.fromJson(_profile!);
  }

  @override
  Future<ProProfile> saveProfile(ProProfile profile) async {
    await _wait(2);
    final base = demoPros.first;
    _profile = {
      ...base,
      ...profile.toJson(),
      'userId': base['userId'],
      'initials': base['initials'],
      'color': base['color'],
      'stats': base['stats'],
    };
    return ProProfile.fromJson(_profile!);
  }

  @override
  Future<List<HireRequest>> incoming() async {
    await _wait();
    return [for (final j in _incoming) if (j['status'] == 'pending') HireRequest.fromJson(j)];
  }

  @override
  Future<String> accept(String requestId) async {
    await _wait(2);
    final j = _incoming.firstWhere((r) => r['id'] == requestId);
    j['status'] = 'accepted';
    j['decidedAt'] = clock.now().toIso8601String();
    return 'andrea';
  }

  @override
  Future<HireRequest> reject(String requestId, {String? reason}) async {
    await _wait();
    final j = _incoming.firstWhere((r) => r['id'] == requestId);
    j['status'] = 'rejected';
    j['rejectReason'] = reason;
    j['decidedAt'] = clock.now().toIso8601String();
    return HireRequest.fromJson(j);
  }
}

class FakeBillingRepository implements BillingRepository {
  FakeBillingRepository({this.pace = const Duration(milliseconds: 300)});
  final Duration pace;

  @override
  Future<BillingSummary> summary({String? month}) async {
    if (pace > Duration.zero) await Future<void>.delayed(pace);
    return BillingSummary.fromJson({
      'month': '2026-12',
      'closesOn': '2026-12-31',
      'activeToday': 12,
      'joinedThisMonth': 2,
      'fromCatalogThisMonth': 1,
      'billable': 14,
      'breakdown': {'activeAndUsed': 12, 'pausedAfterUse': 2, 'catalog': 1},
      'pendingInvitations': 3,
      'history': [
        {'month': '2026-07', 'billable': 8, 'definition': 'estado'},
        {'month': '2026-08', 'billable': 9, 'definition': 'estado'},
        {'month': '2026-09', 'billable': 11, 'definition': 'estado'},
        {'month': '2026-10', 'billable': 11, 'definition': 'estado'},
        {'month': '2026-11', 'billable': 13, 'definition': 'uso'},
        {'month': '2026-12', 'billable': 14, 'definition': 'uso'},
      ],
    });
  }

  @override
  Future<CatalogPage<BillingUser>> users({String? month, String? cursor}) async => const CatalogPage([]);
}

Json _row(String id, String name, int sets, {int? reps, int? durationS, String muscle = '', String gear = ''}) => {
  'rowId': id,
  'exerciseId': id,
  'exercise': {'name': name, 'primaryMuscle': muscle, 'equipment': gear},
  'sets': sets,
  'repsMin': reps,
  'repsMax': reps,
  'durationS': durationS,
  'restS': 45,
};

/// El entrenador IA de muestra: responde según el pedido, con las partes del contrato.
class FakeCoachRepository implements CoachRepository {
  FakeCoachRepository({this.pace = const Duration(milliseconds: 500), this.subscriptionStatus = 'trial'});
  final Duration pace;
  String subscriptionStatus;

  final _events = StreamController<AiThreadEvent>.broadcast();
  final _messages = <Json>[];
  var _seq = 0;

  Future<void> _wait([int n = 1]) => pace == Duration.zero ? Future<void>.value() : Future<void>.delayed(pace * n);

  @override
  Future<CoachState> state() async {
    await _wait();
    return CoachState.fromJson({
      'threadId': 'coach',
      'adjustments': [
        {
          'id': 'adj1',
          'kind': 'progression',
          'status': 'auto_applied',
          'title': 'Subí la sentadilla a 3 × 12',
          'why': 'El lunes hiciste todas las series sin esfuerzo.',
          'client': {'id': 'andrea', 'name': 'Andrea Quispe'},
          'createdAt': '2026-12-08T08:00:00-05:00',
        },
      ],
      'riskBlocked': <Json>[],
    });
  }

  @override
  Future<List<AiMsg>> messages() async {
    await _wait();
    return [for (final m in _messages) AiMsg.fromJson(m)];
  }

  Json _msg(String kind, String body, [List<Json> parts = const []]) => {
    'id': 'cm-${++_seq}',
    'author': {'kind': kind},
    'body': body,
    'parts': parts,
    'status': 'done',
  };

  Json _answer(String text) {
    final t = text.toLowerCase();
    if (t.contains('duele') || t.contains('dolor') || t.contains('molest')) {
      return _msg('ai', '', [
        {
          'type': 'risk',
          'title': 'Un dolor que dura días necesita a una persona',
          'body': 'No sé si es por la sentadilla o por otra cosa, y cambiarte el plan a ciegas podría empeorarlo. Mientras tanto pausé lo que carga la rodilla:',
          'paused': [
            {'exerciseName': 'Sentadilla goblet', 'rowId': 'a1'},
            {'exerciseName': 'Zancada reversa', 'rowId': 'a2'},
          ],
          'alarm': 'Si el dolor es fuerte, se hincha o no puedes apoyar, ve a un médico.',
          'joint': 'rodilla',
        },
        {
          'type': 'actions',
          'items': [
            {'label': 'Buscar un profesional', 'action': 'open_catalog', 'query': {'joint': 'rodilla'}},
            {'label': 'Seguir con el torso por ahora', 'action': 'keep_going'},
          ],
        },
      ]);
    }
    if (t.contains('minutos') || t.contains('poco tiempo') || t.contains('rápido')) {
      return _msg('ai', 'Haz un circuito con lo más importante de hoy. Ya lo cambié en Hoy, solo por esta vez:', [
        {
          'type': 'today_override',
          'date': '2026-12-11',
          'label': 'Hoy · circuito',
          'minutes': 20,
          'rounds': 3,
          'restBetweenRoundsS': 45,
          'rows': [
            _row('c1', 'Sentadilla goblet con mancuerna', 3, reps: 12),
            _row('c2', 'Remo con mancuerna a una mano', 3, reps: 10),
            _row('c3', 'Plancha', 3, durationS: 30),
          ],
        },
        {
          'type': 'actions',
          'items': [
            {'label': 'Ver Hoy', 'action': 'open_today'},
            {'label': 'Mejor el plan completo', 'action': 'send', 'request': 'Mejor hago el plan completo hoy'},
          ],
        },
      ]);
    }
    if (t.contains('correr') || t.contains('sábado') || t.contains('mover')) {
      return _msg(
        'ai',
        'Bien, pero suave: 20 a 25 minutos a un ritmo en que puedas conversar. Moví tu sesión del sábado al domingo para que no se junten.',
      );
    }
    return _msg('ai', 'Tu plan de esta semana tiene 3 días de cuerpo completo en casa. Si me cuentas qué necesitas hoy, lo ajusto.');
  }

  @override
  Future<({AiMsg message, String? runId})> send(String body) async {
    final mine = _msg('person', body);
    _messages.add(mine);
    final runId = 'run-${++_seq}';
    unawaited(() async {
      _events.add(AiRun(runId, running: true, purpose: 'chat'));
      await _wait(3);
      final answer = {..._answer(body), 'runId': runId};
      _messages.add(answer);
      _events
        ..add(AiMessageEvent(AiMsg.fromJson(answer)))
        ..add(AiRun(runId, running: false, purpose: 'chat'));
    }());
    return (message: AiMsg.fromJson(mine), runId: runId);
  }

  @override
  Stream<AiThreadEvent> watch() => _events.stream;

  @override
  Future<({String threadId, String runId})> generatePlan() async {
    await _wait();
    return (threadId: 'coach', runId: 'plan-1');
  }

  @override
  Future<Subscription> subscription() async {
    await _wait();
    return Subscription.fromJson({'status': subscriptionStatus, 'trialEndsAt': '2026-12-25T23:59:00-05:00'});
  }

  @override
  Future<Subscription> startTrial() async {
    await _wait();
    subscriptionStatus = 'trial';
    return subscription();
  }

  @override
  Future<void> resolveInjury(String injuryId) => _wait();
}
