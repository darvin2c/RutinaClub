// Lo que la IA resume de un cliente para el equipo (docs/API-IA.md §11.2 y §11.3): el resumen de
// progreso y el de cada check-in. Los números los calcula la API y Luna solo los cita.

import '../core/api/api_client.dart';
import '../models/json.dart';
import '../models/tracking.dart';
import 'ai_thread.dart' show listOfJson;

/// Quién escribió un texto de la IA: Luna, o la plantilla cuando no hay IA o no pasó la validación.
bool _byLuna(Object? v) => str(v) == 'luna';

class LiftTrend {
  const LiftTrend({required this.exerciseId, required this.name, required this.trend, required this.detail});
  final String exerciseId;
  final String name;

  /// `up`, `flat` o `down`.
  final String trend;

  /// "10 → 12,5 kg en 4 semanas", "2 de 4 series desde el 30 nov".
  final String detail;

  factory LiftTrend.fromJson(Json j) {
    final ex = asJson(j['exercise']);
    return LiftTrend(
      exerciseId: str(ex['id']) ?? '',
      name: str(ex['name']) ?? '',
      trend: str(j['trend']) ?? 'flat',
      detail: str(j['detail']) ?? '',
    );
  }
}

/// `GET /api/clients/:userId/progress/summary`.
class ProgressSummary {
  const ProgressSummary({
    required this.text,
    this.byLuna = false,
    this.weeks = 4,
    this.compliancePct,
    this.complianceDelta,
    this.weightKg,
    this.weightDeltaKg,
    this.waistCm,
    this.waistDeltaCm,
    this.photos = 0,
    this.lifts = const [],
    this.pendingProposalId,
  });
  final String text;
  final bool byLuna;
  final int weeks;
  final int? compliancePct;
  final int? complianceDelta;
  final double? weightKg;
  final double? weightDeltaKg;
  final double? waistCm;
  final double? waistDeltaCm;
  final int photos;
  final List<LiftTrend> lifts;

  /// "Ya te propuse cambiarla por prensa": la propuesta que el texto menciona.
  final String? pendingProposalId;

  factory ProgressSummary.fromJson(Json j) {
    final f = asJson(j['facts']);
    return ProgressSummary(
      text: str(j['text']) ?? '',
      byLuna: _byLuna(j['writtenBy']),
      weeks: toInt(j['weeks']) ?? 4,
      compliancePct: toDouble(f['compliancePct'])?.round(),
      complianceDelta: toDouble(f['complianceDelta'])?.round(),
      weightKg: toDouble(f['weightKg']),
      weightDeltaKg: toDouble(f['weightDeltaKg']),
      waistCm: toDouble(f['waistCm']),
      waistDeltaCm: toDouble(f['waistDeltaCm']),
      photos: toInt(f['photos']) ?? 0,
      lifts: [for (final l in listOfJson(j['lifts'])) LiftTrend.fromJson(l)],
      pendingProposalId: str(j['pendingProposalId']),
    );
  }
}

/// `Checkin.aiSummary` (solo lo ve el equipo).
class CheckinSummary {
  const CheckinSummary({required this.text, this.byLuna = false, this.flags = const []});
  final String text;
  final bool byLuna;

  /// `pain`, `weight_fast` y/o `photos`.
  final List<String> flags;

  bool get pain => flags.contains('pain');
  bool get weightFast => flags.contains('weight_fast');

  static CheckinSummary? maybe(Object? v) {
    if (v is! Map) return null;
    final j = asJson(v);
    final text = str(j['text']);
    if (text == null || text.trim().isEmpty) return null;
    return CheckinSummary(text: text, byLuna: _byLuna(j['writtenBy']), flags: strings(j['flags']));
  }
}

/// Un check-in visto por el equipo: el del cliente y el resumen de la IA (null mientras se arma).
class StaffCheckin {
  const StaffCheckin({required this.checkin, this.summary, this.reviewed = false});
  final Checkin checkin;
  final CheckinSummary? summary;
  final bool reviewed;

  factory StaffCheckin.fromJson(Json j) => StaffCheckin(
    checkin: Checkin.fromJson(j),
    summary: CheckinSummary.maybe(j['aiSummary']),
    reviewed: j['review'] is Map || j['reviewedAt'] != null,
  );
}

/// Lo que el equipo ve del avance de un cliente.
abstract interface class InsightsRepository {
  Future<ProgressSummary> progressSummary(String clientId, {int weeks = 4});
  Future<List<StaffCheckin>> checkins(String clientId);
  Future<Progress> progress(String clientId);

  /// Vuelve a calcular el resumen de un check-in.
  Future<CheckinSummary?> refreshCheckin(String checkinId);
}

class ApiInsightsRepository implements InsightsRepository {
  ApiInsightsRepository(this.api);
  final ApiClient api;

  @override
  Future<ProgressSummary> progressSummary(String clientId, {int weeks = 4}) async =>
      ProgressSummary.fromJson(asJson(await api.get('/api/clients/$clientId/progress/summary', query: {'weeks': weeks})));

  @override
  Future<List<StaffCheckin>> checkins(String clientId) async => [
    for (final j in listOfJson(await api.get('/api/checkins', query: {'clientId': clientId}))) StaffCheckin.fromJson(j),
  ];

  @override
  Future<Progress> progress(String clientId) async =>
      Progress.fromJson(asJson(await api.get('/api/progress', query: {'clientId': clientId})));

  @override
  Future<CheckinSummary?> refreshCheckin(String checkinId) async =>
      CheckinSummary.maybe(await api.post('/api/checkins/$checkinId/summary/refresh'));
}

/// La de muestra (pruebas): Lucía, como en el prototipo.
class FakeInsightsRepository implements InsightsRepository {
  FakeInsightsRepository({this.pace = Duration.zero});
  final Duration pace;

  Future<void> _wait() => pace == Duration.zero ? Future<void>.value() : Future<void>.delayed(pace);

  @override
  Future<ProgressSummary> progressSummary(String clientId, {int weeks = 4}) async {
    await _wait();
    return ProgressSummary.fromJson({
      'text':
          'Bajó 1,7 kg y 3 cm de cintura: va a buen ritmo. Cumple el torso casi completo, pero desde el 30 de noviembre deja la sentadilla a medias por la rodilla; ya te propuse cambiarla por prensa.',
      'writtenBy': 'luna',
      'weeks': weeks,
      'facts': {
        'compliancePct': 78,
        'complianceDelta': 6,
        'weightKg': 66.5,
        'weightDeltaKg': -1.7,
        'waistCm': 74,
        'waistDeltaCm': -3,
        'photos': 2,
        'lastPhotoAt': '2026-12-09',
      },
      'lifts': [
        {
          'exercise': {'id': 'press-inclinado', 'name': 'Press inclinado con mancuernas'},
          'from': '2026-11-12',
          'to': '2026-12-09',
          'trend': 'up',
          'detail': '10 → 12,5 kg en 4 semanas',
        },
        {
          'exercise': {'id': 'sentadilla', 'name': 'Sentadilla con barra'},
          'from': '2026-11-30',
          'to': '2026-12-09',
          'trend': 'down',
          'detail': '40 kg · 2 de 4 series desde el 30 nov',
        },
      ],
      'pendingProposalId': 'p1',
    });
  }

  @override
  Future<List<StaffCheckin>> checkins(String clientId) async {
    await _wait();
    return [
      StaffCheckin.fromJson({
        'id': 'ck2',
        'date': '2026-12-09',
        'weightKg': 66.5,
        'measurements': {'waist': 74},
        'note': 'La rodilla me molesta al bajar escaleras.',
        'aiSummary': {
          'text': 'Bajó 0,4 kg en una semana y 1 cm de cintura. Dice que la rodilla le molesta al bajar escaleras.',
          'writtenBy': 'luna',
          'flags': ['pain'],
        },
      }),
      StaffCheckin.fromJson({
        'id': 'ck1',
        'date': '2026-12-02',
        'weightKg': 66.9,
        'measurements': {'waist': 75},
        'aiSummary': {'text': 'Bajó 0,5 kg contra el anterior. Cumplió 3 de 3 sesiones.', 'writtenBy': 'plantilla', 'flags': <String>[]},
        'review': {'comment': '¡Vas muy bien!', 'by': {'name': 'Karla'}},
      }),
    ];
  }

  @override
  Future<Progress> progress(String clientId) async {
    await _wait();
    return Progress.fromJson({
      'weight': [
        {'date': '2026-11-12', 'kg': 68.2},
        {'date': '2026-11-19', 'kg': 67.6},
        {'date': '2026-11-26', 'kg': 67.3},
        {'date': '2026-12-02', 'kg': 66.9},
        {'date': '2026-12-09', 'kg': 66.5},
      ],
    });
  }

  @override
  Future<CheckinSummary?> refreshCheckin(String checkinId) async {
    await _wait();
    return null;
  }
}
