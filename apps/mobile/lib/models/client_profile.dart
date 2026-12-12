import 'json.dart';
import 'profile.dart' show Clearance;

/// Una lesión o molestia de la ficha (`ClientProfile.injuries`).
class Injury {
  const Injury({
    required this.id,
    required this.joint,
    this.side,
    required this.description,
    this.since,
    required this.status,
    required this.source,
    this.confirmedBy,
  });

  factory Injury.fromJson(Json j) {
    final confirmed = j['confirmedBy'];
    return Injury(
      id: str(j['id']) ?? '',
      joint: str(j['joint']) ?? 'otra',
      side: str(j['side']),
      description: str(j['description']) ?? '',
      since: str(j['since']),
      status: str(j['status']) ?? 'activa',
      source: str(j['source']) ?? 'cliente',
      confirmedBy: confirmed is Map ? str(confirmed['name']) : null,
    );
  }

  final String id;

  /// `rodilla`, `espalda_baja`, `hombro`, `codo`, `muneca`, `cadera`, `tobillo`, `cuello` u `otra`.
  final String joint;

  /// `izquierda`, `derecha` o `ambas`.
  final String? side;
  final String description;

  /// AAAA-MM-DD.
  final String? since;

  /// `activa` o `resuelta`.
  final String status;

  /// `cliente`, `profesional` o `ia_detectada`.
  final String source;

  /// Nombre del profesional que la confirmó (o la registró).
  final String? confirmedBy;

  bool get active => status == 'activa';

  /// La zona con su lado: «Rodilla izquierda», «Espalda baja».
  String get title {
    final base = jointLabels[joint] ?? 'Otra molestia';
    if (joint == 'otra') return 'Otra molestia';
    final masc = const {'hombro', 'codo', 'tobillo', 'cuello'}.contains(joint);
    return switch (side) {
      'izquierda' => '$base ${masc ? 'izquierdo' : 'izquierda'}',
      'derecha' => '$base ${masc ? 'derecho' : 'derecha'}',
      'ambas' => '$base, ambos lados',
      _ => base,
    };
  }
}

/// La ficha de una persona (`GET /api/me/profile` o `/api/clients/:id/profile`). Solo lo que la app
/// muestra y edita; el resto (PAR-Q, señales de riesgo) se lee donde hace falta.
class ClientProfile {
  const ClientProfile({
    this.goal,
    this.goalDetail,
    this.targetWeightKg,
    this.level,
    this.places = const [],
    this.equipmentItems = const [],
    this.equipmentNotes,
    this.daysPerWeek,
    this.sessionMinutes,
    this.foodStyle = const [],
    this.allergies = const [],
    this.foodDislikes = const [],
    this.injuries = const [],
    this.injuriesAnswered = false,
    this.heightCm,
    this.weightKg,
    this.birthDate,
    this.sex,
    this.lastWeightKg,
    this.completeness = 0,
    this.parq,
  });

  factory ClientProfile.fromJson(Json j) {
    final eq = j['equipment'] is Map ? asJson(j['equipment']) : const <String, dynamic>{};
    return ClientProfile(
      goal: str(j['goal']),
      goalDetail: str(j['goalDetail']),
      targetWeightKg: toDouble(j['targetWeightKg']),
      level: str(j['level']),
      places: strings(eq['places']),
      equipmentItems: strings(eq['items']),
      equipmentNotes: str(eq['notes']),
      daysPerWeek: toInt(j['daysPerWeek']),
      sessionMinutes: toInt(j['sessionMinutes']),
      foodStyle: strings(j['foodStyle']),
      allergies: strings(j['allergies']),
      foodDislikes: strings(j['foodDislikes']),
      injuries: listOf(j['injuries'], Injury.fromJson),
      injuriesAnswered: j['injuriesAnswered'] == true,
      heightCm: toDouble(j['heightCm']),
      weightKg: toDouble(j['weightKg']),
      birthDate: str(j['birthDate']),
      sex: str(j['sex']),
      lastWeightKg: j['measurements'] is Map ? toDouble((j['measurements'] as Map)['weightKg']) : null,
      completeness: toInt(j['completeness']) ?? 0,
      parq: j['parq'] is Map ? Clearance.fromJson(asJson(j['parq'])) : null,
    );
  }

  final String? goal;
  final String? goalDetail;
  final double? targetWeightKg;
  final String? level;
  final List<String> places;
  final List<String> equipmentItems;
  final String? equipmentNotes;
  final int? daysPerWeek;
  final int? sessionMinutes;
  final List<String> foodStyle;
  final List<String> allergies;
  final List<String> foodDislikes;
  final List<Injury> injuries;
  final bool injuriesAnswered;
  final double? heightCm;
  final double? weightKg;
  final String? birthDate;
  final String? sex;

  /// El peso de su último check-in (o el de la ficha): el de hoy, aunque la ficha no tenga uno.
  final double? lastWeightKg;
  final int completeness;

  /// Su filtro de salud (PAR-Q); null si aún no lo responde.
  final Clearance? parq;

  List<Injury> get activeInjuries => [for (final i in injuries) if (i.active) i];
  List<Injury> get resolvedInjuries => [for (final i in injuries) if (!i.active) i];
}

/// Opciones de cada dato de la ficha, con las mismas claves que la API (`profilePatchSchema`).
/// Son todas las que acepta la API, no solo las de la ficha guiada: lo que puso un profesional
/// (p. ej. «Mantener» o 1 día por semana) se ve y se conserva al guardar.
const goalLabels = {
  'bajar_grasa': 'Bajar grasa',
  'ganar_musculo': 'Ganar músculo',
  'energia': 'Sentirme con más energía',
  'rendimiento': 'Rendir en un deporte',
  'rehabilitacion': 'Recuperarme de una lesión',
  'mantener': 'Mantenerme',
};
/// Las mismas que en la ficha guiada (`LEVEL_OPTIONS` de la API), para la persona y para su profesional.
const levelLabels = {'principiante': 'Empiezo de cero', 'intermedio': 'Entreno a veces', 'avanzado': 'Entreno hace años'};
const placeLabels = {'gym': 'En un gym', 'casa': 'En casa', 'aire_libre': 'Al aire libre'};
const equipmentLabels = {
  'mancuernas': 'Mancuernas',
  'banda': 'Banda elástica',
  'kettlebell': 'Kettlebell',
  'barra': 'Barra',
  'banco': 'Banco',
  'peso_corporal': 'Solo mi cuerpo',
  'maquina': 'Máquinas',
  'polea': 'Polea',
  'otro': 'Otro',
};
const minuteOptions = [20, 30, 40, 45, 60, 75, 90];
const foodStyleLabels = {
  'casa': 'Comida de casa',
  'taper': 'Almuerzo de táper',
  'poco_tiempo': 'Poco tiempo para cocinar',
  'vegetariana': 'Vegetariana',
  'vegana': 'Vegana',
};
const allergyLabels = {
  'lactosa': 'Lactosa',
  'gluten': 'Gluten',
  'mariscos': 'Mariscos',
  'mani': 'Maní',
  'huevo': 'Huevo',
  'soya': 'Soya',
  'frutos_secos': 'Frutos secos',
  'pescado': 'Pescado',
};
const sexLabels = {'f': 'Mujer', 'm': 'Hombre', 'x': 'Prefiero no decirlo'};
const jointLabels = {
  'rodilla': 'Rodilla',
  'espalda_baja': 'Espalda baja',
  'hombro': 'Hombro',
  'codo': 'Codo',
  'muneca': 'Muñeca',
  'cadera': 'Cadera',
  'tobillo': 'Tobillo',
  'cuello': 'Cuello',
  'otra': 'Otra',
};

/// Las seis preguntas del filtro de salud, como en el alta (`PARQ_QUESTIONS` de la API).
const parqQuestions = {
  'heart': '¿Un médico te dijo que tienes un problema del corazón?',
  'chestPain': '¿Sientes dolor en el pecho al hacer actividad física?',
  'dizziness': '¿Te has mareado o desmayado en el último año?',
  'bloodPressure': '¿Tienes presión alta o tomas medicinas para ella?',
  'joints': '¿Tienes un problema de huesos o articulaciones que empeore al moverte?',
  'pregnancy': '¿Estás embarazada o diste a luz hace menos de 6 meses?',
};

/// Cada marca en pocas palabras (las mismas que el aviso al equipo).
const parqShort = {
  'heart': 'un problema del corazón',
  'chestPain': 'dolor en el pecho al moverse',
  'dizziness': 'mareos o desmayos',
  'bloodPressure': 'presión alta',
  'joints': 'un problema de huesos o articulaciones',
  'pregnancy': 'embarazo o parto reciente',
};

/// «presión alta», «presión alta y mareos o desmayos», «a, b y c».
String parqList(Iterable<String> flags) {
  final w = [for (final f in flags) parqShort[f] ?? f];
  if (w.length < 2) return w.join();
  return '${w.sublist(0, w.length - 1).join(', ')} y ${w.last}';
}
