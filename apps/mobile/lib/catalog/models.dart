// Catálogo de profesionales, contratar, puntuar y Mi plan (docs/API-IA.md §8.2, §9 y §10).
// Sin precios ni montos en ninguna parte (D3): la tarifa la acuerdan entre ellos.

import '../models/json.dart';
import '../pro/ai_thread.dart' show listOfJson;
import '../pro/proposals.dart' show proposalFromJson;
import '../pro/models.dart' show Proposal;
import 'districts.dart';

/// Lo que dice el catálogo de cada especialidad ("rodilla_espalda" → "Rodilla y espalda").
const specialtyLabels = {
  'rodilla_espalda': 'Rodilla y espalda',
  'bajar_grasa': 'Bajar grasa',
  'ganar_musculo': 'Ganar músculo',
  'principiantes': 'Principiantes',
  'sin_lactosa': 'Sin lactosa',
  'fuerza': 'Fuerza',
  'rehabilitacion': 'Rehabilitación',
  'rendimiento': 'Rendimiento',
  'embarazo': 'Embarazo y posparto',
  'adultos_mayores': 'Adultos mayores',
  'vegetariano': 'Vegetariano',
};

const goalLabels = {
  'bajar_grasa': 'Bajar grasa',
  'ganar_musculo': 'Ganar músculo',
  'rehabilitacion': 'Rehabilitación',
  'rendimiento': 'Rendimiento',
};

const jointLabels = {
  'rodilla': 'rodilla',
  'espalda_baja': 'espalda baja',
  'hombro': 'hombro',
  'cadera': 'cadera',
  'tobillo': 'tobillo',
  'muneca': 'muñeca',
  'cuello': 'cuello',
  'codo': 'codo',
};

const reviewTagLabels = {
  'responde_rapido': 'Responde rápido',
  'explica_bien': 'Explica bien',
  'planes_a_medida': 'Planes a mi medida',
  'me_motiva': 'Me motiva',
};

String specialtyLabel(String s) => specialtyLabels[s] ?? _human(s);

/// Los idiomas del perfil: se guardan por código (`es`, `en`…). Perfiles viejos o de la web pueden
/// traer el nombre ("español"): [languageCode] los lleva al código y [languageLabel] los muestra.
const languageLabels = {
  'es': 'Español',
  'en': 'Inglés',
  'qu': 'Quechua',
  'ay': 'Aimara',
  'pt': 'Portugués',
  'fr': 'Francés',
  'it': 'Italiano',
};

String _foldLang(String s) {
  const from = 'áéíóúñ';
  const to = 'aeioun';
  return [for (final ch in s.trim().toLowerCase().split('')) from.contains(ch) ? to[from.indexOf(ch)] : ch].join();
}

String languageCode(String raw) {
  final k = _foldLang(raw);
  if (languageLabels.containsKey(k)) return k;
  for (final e in languageLabels.entries) {
    if (_foldLang(e.value) == k) return e.key;
  }
  return raw.trim();
}

String languageLabel(String raw) => languageLabels[languageCode(raw)] ?? _human(raw.trim());

/// "Español e inglés", "Español, quechua e inglés".
String languagesLine(List<String> raw) {
  final names = <String>[];
  for (final l in raw) {
    final n = languageLabel(l);
    if (n.isNotEmpty && !names.contains(n)) names.add(n);
  }
  if (names.isEmpty) return '';
  final lower = [names.first, for (final n in names.skip(1)) n.toLowerCase()];
  if (lower.length == 1) return lower.first;
  final last = lower.last;
  // "e" delante de "i" (e inglés, e italiano).
  final y = _foldLang(last).startsWith('i') ? 'e' : 'y';
  return '${lower.sublist(0, lower.length - 1).join(', ')} $y $last';
}

/// Lo mínimo de estrellas para el filtro (el catálogo acepta 1 a 5).
const ratingOptions = [4.5, 4.0, 3.5];

String ratingLabel(double r) => '${r.toStringAsFixed(1).replaceAll('.', ',')} o más';
String goalLabel(String s) => goalLabels[s] ?? _human(s);

String _human(String s) {
  final t = s.replaceAll('_', ' ');
  return t.isEmpty ? t : t[0].toUpperCase() + t.substring(1);
}

/// "Surco y online", "Online", "Surco".
String modalityText(List<String> modality, List<String> districts) {
  final inPerson = modality.contains('presencial') && districts.isNotEmpty;
  final online = modality.contains('online');
  if (inPerson && online) return '${districts.first} y online';
  if (inPerson) return districts.first;
  if (online) return 'Online';
  return districts.isNotEmpty ? districts.first : '';
}

/// "1 h", "3 h", "25 min", "1 día". Null sin datos.
String? responseText(int? minutes) {
  if (minutes == null) return null;
  if (minutes < 60) return '$minutes min';
  final h = (minutes / 60).round();
  if (h < 24) return '$h h';
  final d = (h / 24).round();
  return d == 1 ? '1 día' : '$d días';
}

/// "4,9" (coma decimal, como se lee en Perú).
String ratingText(double r) => r.toStringAsFixed(1).replaceAll('.', ',');

/// Cifras de los últimos 90 días. Todo puede faltar en quien recién empieza: se muestra "Nuevo".
class ProStats {
  const ProStats({this.rating, this.reviewsCount = 0, this.activeClients = 0, this.responseMedianMinutes, this.compliancePct});
  final double? rating;
  final int reviewsCount;
  final int activeClients;
  final int? responseMedianMinutes;
  final int? compliancePct;

  factory ProStats.fromJson(Json j) => ProStats(
    rating: toDouble(j['rating']),
    reviewsCount: toInt(j['reviewsCount']) ?? 0,
    activeClients: toInt(j['activeClients']) ?? 0,
    responseMedianMinutes: toInt(j['responseMedianMinutes']),
    compliancePct: toDouble(j['compliancePct'])?.round(),
  );
}

/// Lo que hace, si no escribió su oficio ([ProCard.title]): sin adivinar su género.
const disciplineNouns = {'training': 'Entrenamiento personal', 'nutrition': 'Nutrición'};

/// Sugerencias para su oficio en el perfil público (lo escribe a su manera; máx. 40).
const titleSuggestions = [
  'Entrenadora',
  'Entrenador',
  'Nutricionista',
  'Entrenadora y nutricionista',
  'Entrenador y nutricionista',
  'Fisioterapeuta',
];

/// Una fila del catálogo.
class ProCard {
  const ProCard({
    required this.userId,
    required this.displayName,
    required this.initials,
    required this.color,
    required this.headline,
    this.specialties = const [],
    this.modality = const [],
    this.districts = const [],
    this.stats = const ProStats(),
    this.distanceKm,
    this.disciplines = const [],
    this.image,
    this.title,
  });
  final String userId;
  final String displayName;
  final String initials;

  /// "#E91E63": sin fotos de personas, iniciales sobre su color.
  final String color;

  /// Su frase, con su voz: "Vuelve a entrenar sin dolor de rodilla".
  final String headline;
  final List<String> specialties;
  final List<String> modality;
  final List<String> districts;
  final ProStats stats;
  final double? distanceKm;

  /// `training` | `nutrition` (pedido a la API en ProCard; vacío mientras no llegue).
  final List<String> disciplines;

  /// Su foto, si la API la manda; si no, sus iniciales.
  final String? image;

  /// Su oficio como lo escribe: "Entrenadora", "Nutricionista" (null si no lo puso).
  final String? title;

  /// Su oficio o, sin él, lo que hace ("Entrenamiento personal", "Nutrición").
  String get role {
    final t = title?.trim() ?? '';
    if (t.isNotEmpty) return t;
    final what = [for (final d in disciplines) ?disciplineNouns[d]];
    return what.join(' y ');
  }

  /// "Entrenadora · Surco y online": su oficio y dónde atiende.
  String get roleLine {
    final where = modalityText(modality, districts);
    return [if (role.isNotEmpty) role, if (where.isNotEmpty) where].join(' · ');
  }

  String get firstName => displayName.split(' ').first;

  factory ProCard.fromJson(Json j) => ProCard(
    userId: str(j['userId']) ?? '',
    displayName: str(j['displayName']) ?? '',
    initials: str(j['initials']) ?? '',
    color: str(j['color']) ?? '#FF5A1F',
    headline: str(j['headline']) ?? '',
    specialties: strings(j['specialties']),
    modality: strings(j['modality']),
    // La API manda la clave (`santiago_de_surco`); se muestra y se vuelve a mandar por su nombre.
    districts: strings(j['districts']).map(districtName).toList(),
    stats: ProStats.fromJson(asJson(j['stats'])),
    distanceKm: toDouble(j['distanceKm']),
    disciplines: strings(j['disciplines']),
    image: str(j['image']),
    title: str(j['title']),
  );
}

class ReviewReply {
  const ReviewReply({required this.text, required this.at});
  final String text;
  final DateTime at;
}

class Review {
  const Review({
    required this.id,
    required this.author,
    required this.stars,
    this.tags = const [],
    this.comment,
    this.reply,
    this.status = 'published',
    required this.createdAt,
    this.editedAt,
  });
  final String id;

  /// "Lucía F.".
  final String author;
  final int stars;
  final List<String> tags;
  final String? comment;
  final ReviewReply? reply;

  /// `published`, `held` (en revisión) o `removed`.
  final String status;
  final DateTime createdAt;
  final DateTime? editedAt;

  bool get held => status == 'held';

  factory Review.fromJson(Json j) {
    final reply = j['reply'] is Map ? asJson(j['reply']) : null;
    return Review(
      id: str(j['id']) ?? '',
      author: str(asJson(j['author'])['displayName']) ?? '',
      stars: (toInt(j['stars']) ?? 0).clamp(1, 5),
      tags: strings(j['tags']),
      comment: str(j['comment']),
      reply: reply == null ? null : ReviewReply(text: str(reply['text']) ?? '', at: parseDate(reply['at']) ?? DateTime(2000)),
      status: str(j['status']) ?? 'published',
      createdAt: parseDate(j['createdAt']) ?? DateTime(2000),
      editedAt: parseDate(j['editedAt']),
    );
  }
}

class ProOrg {
  const ProOrg({required this.id, required this.name, required this.kind});
  final String id;
  final String name;

  /// `gym` o `trainer`.
  final String kind;
}

/// El perfil público (opt-in). Lo ve cualquiera en el catálogo; el profesional lo edita.
class ProProfile {
  const ProProfile({
    required this.card,
    this.visible = false,
    this.disciplines = const [],
    this.bio = '',
    this.goals = const [],
    this.languages = const [],
    this.acceptsClients = true,
    this.hireOrgId,
    this.orgs = const [],
    this.reviews = const [],
  });
  final ProCard card;
  final bool visible;

  /// `training` y/o `nutrition`.
  final List<String> disciplines;
  final String bio;
  final List<String> goals;
  final List<String> languages;
  final bool acceptsClients;

  /// Donde entra quien la contrata: su espacio independiente o el gym (§9.4).
  final String? hireOrgId;
  final List<ProOrg> orgs;

  /// Las 3 últimas.
  final List<Review> reviews;

  String get userId => card.userId;
  String get firstName => card.firstName;

  factory ProProfile.fromJson(Json j) => ProProfile(
    card: ProCard.fromJson(j),
    visible: j['visible'] == true,
    disciplines: strings(j['disciplines']),
    bio: str(j['bio']) ?? '',
    goals: strings(j['goals']),
    languages: strings(j['languages']),
    acceptsClients: j['acceptsClients'] != false,
    hireOrgId: str(j['hireOrgId']),
    orgs: [
      for (final o in listOfJson(j['orgs'])) ProOrg(id: str(o['id']) ?? '', name: str(o['name']) ?? '', kind: str(o['kind']) ?? ''),
    ],
    reviews: [for (final r in listOfJson(j['reviews'])) Review.fromJson(r)],
  );

  /// Lo que se manda con `PUT /api/me/pro-profile`.
  Json toJson() => {
    'visible': visible,
    'displayName': card.displayName,
    'title': card.title?.trim().isEmpty ?? true ? null : card.title!.trim(),
    'headline': card.headline,
    'bio': bio,
    'disciplines': disciplines,
    'specialties': card.specialties,
    'goals': goals,
    'modality': card.modality,
    'districts': card.districts,
    'languages': languages,
    'acceptsClients': acceptsClients,
    'hireOrgId': ?hireOrgId,
  };
}

/// Filtros de la búsqueda (§9.2). Sin precio: no hay forma de pagar para subir.
class CatalogQuery {
  const CatalogQuery({this.q = '', this.goal, this.specialty, this.modality, this.district, this.joint, this.near, this.minRating});
  final String q;
  final String? goal;
  final String? specialty;

  /// `presencial` u `online`.
  final String? modality;
  final String? district;

  /// La articulación que sugirió buscar el entrenador IA ("rodilla").
  final String? joint;

  /// Para ordenar por cercanía (distrito).
  final String? near;
  final double? minRating;

  bool get isEmpty =>
      q.trim().isEmpty && goal == null && specialty == null && modality == null && district == null && joint == null && minRating == null;

  CatalogQuery copyWith({
    String? q,
    String? goal,
    String? specialty,
    String? modality,
    String? district,
    String? joint,
    String? near,
    double? minRating,
    bool clearGoal = false,
    bool clearSpecialty = false,
    bool clearModality = false,
    bool clearDistrict = false,
    bool clearJoint = false,
    bool clearMinRating = false,
  }) => CatalogQuery(
    q: q ?? this.q,
    goal: clearGoal ? null : goal ?? this.goal,
    specialty: clearSpecialty ? null : specialty ?? this.specialty,
    modality: clearModality ? null : modality ?? this.modality,
    district: clearDistrict ? null : district ?? this.district,
    joint: clearJoint ? null : joint ?? this.joint,
    near: near ?? this.near,
    minRating: clearMinRating ? null : minRating ?? this.minRating,
  );

  Map<String, dynamic> toQuery() => {
    if (q.trim().isNotEmpty) 'q': q.trim(),
    'goal': goal,
    'specialty': specialty,
    'modality': modality,
    'district': district,
    'joint': joint,
    'near': near ?? district,
    'minRating': minRating,
  };

  @override
  bool operator ==(Object other) =>
      other is CatalogQuery &&
      other.q == q &&
      other.goal == goal &&
      other.specialty == specialty &&
      other.modality == modality &&
      other.district == district &&
      other.joint == joint &&
      other.near == near &&
      other.minRating == minRating;

  @override
  int get hashCode => Object.hash(q, goal, specialty, modality, district, joint, near, minRating);
}

/// Una página de una lista con `X-Next-Cursor`.
class CatalogPage<T> {
  const CatalogPage(this.items, {this.nextCursor});
  final List<T> items;
  final String? nextCursor;
}

/// Una señal de riesgo de la ficha (§3.1), como la ve el profesional en la solicitud.
class RiskSignal {
  const RiskSignal({required this.id, required this.kind, required this.detail, this.joint, required this.openedAt, this.quote});
  final String id;

  /// `dolor`, `condicion_medica`, `embarazo`, `perdida_rapida` o `parq`.
  final String kind;
  final String detail;
  final String? joint;
  final DateTime openedAt;
  final String? quote;

  factory RiskSignal.fromJson(Json j) => RiskSignal(
    id: str(j['id']) ?? '',
    kind: str(j['kind']) ?? 'dolor',
    detail: str(j['detail']) ?? '',
    joint: str(j['joint']),
    openedAt: parseDate(j['openedAt']) ?? DateTime(2000),
    quote: str(asJson(j['source'])['quote']),
  );
}

/// Lo que el profesional ve de quien pide: su ficha, sus señales, sesiones y plan.
class HireSnapshot {
  const HireSnapshot({this.facts = const [], this.risks = const [], this.sessions = 0, this.compliancePct, this.plan = const []});

  /// La ficha en frases cortas: "Bajar grasa", "Principiante", "En casa: mancuernas y banda"…
  final List<String> facts;
  final List<RiskSignal> risks;
  final int sessions;
  final int? compliancePct;

  /// "Cuerpo completo · 3 días".
  final List<String> plan;

  factory HireSnapshot.fromJson(Json j) {
    final p = asJson(j['profile']);
    final facts = <String>[
      if (str(p['goal']) case final g?) goalLabel(g),
      if (str(p['level']) case final l?) _human(l),
      ..._equipment(asJson(p['equipment'])),
      ?_schedule(p),
      ..._food(p),
    ];
    return HireSnapshot(
      facts: facts,
      risks: [for (final r in listOfJson(j['riskSignals'])) RiskSignal.fromJson(r)],
      sessions: toInt(j['sessions']) ?? 0,
      compliancePct: toDouble(j['compliancePct'])?.round(),
      plan: [for (final r in listOfJson(j['plan'])) str(r['name']) ?? ''],
    );
  }

  static List<String> _equipment(Json e) {
    final places = strings(e['places']);
    if (places.isEmpty) return const [];
    final where = places.contains('casa') ? 'En casa' : places.contains('gym') ? 'En el gym' : 'Al aire libre';
    final items = strings(e['items']).map(_equipmentName).toList();
    if (items.isEmpty || places.contains('gym')) return [where];
    return ['$where: ${items.take(2).join(' y ')}'];
  }

  static String _equipmentName(String e) => switch (e) {
    'mancuernas' => 'mancuernas',
    'banda' || 'bandas' => 'banda',
    'barra' => 'barra',
    'kettlebell' => 'kettlebell',
    'colchoneta' => 'colchoneta',
    _ => e.replaceAll('_', ' '),
  };

  static String? _schedule(Json p) {
    final days = toInt(p['daysPerWeek']);
    final minutes = toInt(p['sessionMinutes']);
    if (days == null) return null;
    return minutes == null ? '$days días' : '$days días · $minutes min';
  }

  static List<String> _food(Json p) => [
    for (final x in {...strings(p['allergies']), ...strings(p['intolerances'])})
      if (x == 'lactosa') 'Sin lactosa' else 'Sin ${x.replaceAll('_', ' ')}',
  ];
}

/// Pedir entrenar con alguien del catálogo (§9.3). Vence a los 7 días.
class HireRequest {
  const HireRequest({
    required this.id,
    required this.fromName,
    required this.fromInitials,
    this.fromDistrict,
    required this.toUserId,
    required this.toName,
    required this.status,
    this.message = '',
    this.shareHistory = true,
    this.snapshot = const HireSnapshot(),
    this.searchedFor,
    this.aiRecommended = false,
    this.aiSummary,
    required this.createdAt,
    required this.expiresAt,
    this.decidedAt,
    this.rejectReason,
  });
  final String id;
  final String fromName;
  final String fromInitials;
  final String? fromDistrict;
  final String toUserId;
  final String toName;

  /// `pending`, `accepted`, `rejected`, `canceled` o `expired`.
  final String status;
  final String message;
  final bool shareHistory;
  final HireSnapshot snapshot;

  /// "Buscó «bajar grasa» y «rehabilitación» en Surco".
  final String? searchedFor;
  final bool aiRecommended;

  /// Lo que la IA resume de quien pide (Luna).
  final String? aiSummary;
  final DateTime createdAt;
  final DateTime expiresAt;
  final DateTime? decidedAt;
  final String? rejectReason;

  bool get pending => status == 'pending';
  String get fromFirst => fromName.split(' ').first;
  String get toFirst => toName.split(' ').first;

  factory HireRequest.fromJson(Json j) {
    final from = asJson(j['from']);
    final to = asJson(j['to']);
    final s = j['searchedFor'] is Map ? asJson(j['searchedFor']) : null;
    return HireRequest(
      id: str(j['id']) ?? '',
      fromName: str(from['name']) ?? '',
      fromInitials: str(from['initials']) ?? '',
      fromDistrict: str(from['district']),
      toUserId: str(to['userId']) ?? '',
      toName: str(to['name']) ?? '',
      status: str(j['status']) ?? 'pending',
      message: str(j['message']) ?? '',
      shareHistory: j['shareHistory'] != false,
      snapshot: HireSnapshot.fromJson(asJson(j['snapshot'])),
      searchedFor: s == null ? null : _searched(s),
      aiRecommended: j['aiRecommended'] == true,
      aiSummary: str(j['aiSummary']),
      createdAt: parseDate(j['createdAt']) ?? DateTime(2000),
      expiresAt: parseDate(j['expiresAt']) ?? DateTime(2000),
      decidedAt: parseDate(j['decidedAt']),
      rejectReason: str(j['rejectReason']),
    );
  }

  static String? _searched(Json s) {
    final what = [
      if (str(s['goal']) case final g?) '«${goalLabel(g).toLowerCase()}»',
      if (str(s['joint']) case final j?) '«${jointLabels[j] ?? j}»',
    ];
    if (what.isEmpty) return null;
    final where = str(s['district']);
    return 'Buscó ${what.join(' y ')}${where == null ? '' : ' en $where'}';
  }
}

/// Un mensaje del hilo corto de la solicitud, mientras está pendiente.
class HireMessage {
  const HireMessage({required this.id, required this.authorId, required this.authorName, required this.body, required this.at, this.mine});
  final String id;
  final String authorId;
  final String authorName;
  final String body;
  final DateTime at;

  /// Lo escribió quien usa la app (lo dice la API).
  final bool? mine;

  factory HireMessage.fromJson(Json j) {
    final a = asJson(j['author']);
    return HireMessage(
      id: str(j['id']) ?? '',
      authorId: str(a['id']) ?? '',
      authorName: str(a['name']) ?? '',
      body: str(j['body']) ?? '',
      at: parseDate(j['createdAt']) ?? DateTime(2000),
      mine: j['mine'] is bool ? j['mine'] as bool : null,
    );
  }
}

/// A quién puede puntuar (§9.6). La API decide cuándo aparece la tarjeta ([prompt]).
class Reviewable {
  const Reviewable({required this.userId, required this.name, this.weeksTogether = 0, this.existing, this.canWriteAt, this.prompt = false});
  final String userId;
  final String name;
  final int weeksTogether;
  final Review? existing;

  /// Ya puntuó hace menos de 30 días: desde cuándo puede actualizar.
  final DateTime? canWriteAt;
  final bool prompt;

  String get firstName => name.split(' ').first;

  factory Reviewable.fromJson(Json j) {
    final p = asJson(j['professional']);
    return Reviewable(
      userId: str(p['userId']) ?? '',
      name: str(p['name']) ?? '',
      weeksTogether: toInt(j['weeksTogether']) ?? 0,
      existing: j['existing'] is Map ? Review.fromJson(asJson(j['existing'])) : null,
      canWriteAt: parseDate(j['canWriteAt']),
      prompt: j['prompt'] == true,
    );
  }
}

/// "Mi plan" (§10.2): solo conteos, sin montos.
class BillingSummary {
  const BillingSummary({
    required this.month,
    required this.closesOn,
    this.activeToday = 0,
    this.joinedThisMonth = 0,
    this.fromCatalogThisMonth = 0,
    this.billable = 0,
    this.activeAndUsed = 0,
    this.pausedAfterUse = 0,
    this.catalog = 0,
    this.pendingInvitations = 0,
    this.history = const [],
  });
  final String month;
  final DateTime closesOn;
  final int activeToday;
  final int joinedThisMonth;
  final int fromCatalogThisMonth;

  /// Usaron la app en el mes: los que se cobran.
  final int billable;
  final int activeAndUsed;
  final int pausedAfterUse;
  final int catalog;
  final int pendingInvitations;

  /// 6 meses. `definition`: `uso` (desde el corte) o `estado` (antes).
  final List<({String month, int billable, bool byUse})> history;

  factory BillingSummary.fromJson(Json j) {
    final b = asJson(j['breakdown']);
    return BillingSummary(
      month: str(j['month']) ?? '',
      closesOn: parseDate(j['closesOn']) ?? DateTime(2000),
      activeToday: toInt(j['activeToday']) ?? 0,
      joinedThisMonth: toInt(j['joinedThisMonth']) ?? 0,
      fromCatalogThisMonth: toInt(j['fromCatalogThisMonth']) ?? 0,
      billable: toInt(j['billable']) ?? 0,
      activeAndUsed: toInt(b['activeAndUsed']) ?? 0,
      pausedAfterUse: toInt(b['pausedAfterUse']) ?? 0,
      catalog: toInt(b['catalog']) ?? 0,
      pendingInvitations: toInt(j['pendingInvitations']) ?? 0,
      history: [
        for (final h in listOfJson(j['history']))
          (month: str(h['month']) ?? '', billable: toInt(h['billable']) ?? 0, byUse: str(h['definition']) != 'estado'),
      ],
    );
  }
}

class BillingUser {
  const BillingUser({required this.id, required this.name, this.firstUseAt, this.catalog = false, this.status = 'active', this.pausedAt});
  final String id;
  final String name;
  final DateTime? firstUseAt;
  final bool catalog;
  final String status;
  final DateTime? pausedAt;

  factory BillingUser.fromJson(Json j) {
    final c = asJson(j['client']);
    return BillingUser(
      id: str(c['id']) ?? '',
      name: str(c['name']) ?? '',
      firstUseAt: parseDate(j['firstUseAt']),
      catalog: str(j['origin']) == 'catalog',
      status: str(j['status']) ?? 'active',
      pausedAt: parseDate(j['pausedAt']),
    );
  }
}

/// El cupo del usuario directo (§8.2), sin montos: "Ver planes" abre la web.
class Subscription {
  const Subscription({this.status = 'none', this.trialEndsAt});

  /// `none`, `trial`, `active` o `lapsed`.
  final String status;
  final DateTime? trialEndsAt;

  bool get active => status == 'trial' || status == 'active';

  factory Subscription.fromJson(Json j) => Subscription(status: str(j['status']) ?? 'none', trialEndsAt: parseDate(j['trialEndsAt']));
}

/// El entrenador IA del usuario directo: su hilo, lo que ajustó solo y lo que no quiso ajustar.
class CoachState {
  const CoachState({this.threadId, this.adjustments = const [], this.riskBlocked = const []});
  final String? threadId;
  final List<Proposal> adjustments;
  final List<Proposal> riskBlocked;

  factory CoachState.fromJson(Json j) => CoachState(
    threadId: str(j['threadId']),
    adjustments: [for (final p in listOfJson(j['adjustments'])) proposalFromJson(p)],
    riskBlocked: [for (final p in listOfJson(j['riskBlocked'])) proposalFromJson(p)],
  );
}
