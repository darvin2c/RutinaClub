import 'package:clock/clock.dart';

import 'diet.dart';
import 'json.dart';

const muscleNames = {
  'pecho': 'Pecho',
  'espalda': 'Espalda',
  'hombros': 'Hombros',
  'biceps': 'Bíceps',
  'triceps': 'Tríceps',
  'antebrazos': 'Antebrazos',
  'abdomen': 'Abdomen',
  'gluteos': 'Glúteos',
  'cuadriceps': 'Cuádriceps',
  'isquiotibiales': 'Isquiotibiales',
  'pantorrillas': 'Pantorrillas',
  'aductores': 'Aductores',
  'cuerpo_completo': 'Cuerpo completo',
  'cardio': 'Cardio',
};

const equipmentNames = {
  'barra': 'Barra',
  'mancuernas': 'Mancuernas',
  'maquina': 'Máquina',
  'polea': 'Polea',
  'peso_corporal': 'Peso corporal',
  'kettlebell': 'Kettlebell',
  'banda': 'Banda',
  'banco': 'Banco',
  'otro': 'Otro',
};

String muscleName(String key) => muscleNames[key] ?? key;

class Exercise {
  const Exercise({
    required this.id,
    required this.name,
    required this.primaryMuscle,
    this.secondaryMuscles = const [],
    this.equipment = 'otro',
    this.level = 'principiante',
    this.instructions = const [],
    this.tips = const [],
    this.mediaUrl,
    this.source = '',
  });

  factory Exercise.fromJson(Json j) => Exercise(
        id: str(j['id']) ?? '',
        name: str(j['name']) ?? '',
        primaryMuscle: str(j['primaryMuscle']) ?? '',
        secondaryMuscles: strings(j['secondaryMuscles']),
        equipment: str(j['equipment']) ?? 'otro',
        level: str(j['level']) ?? 'principiante',
        instructions: strings(j['instructions']),
        tips: strings(j['tips']),
        mediaUrl: str(j['mediaUrl']),
        source: str(j['source']) ?? '',
      );

  final String id;
  final String name;
  final String primaryMuscle;
  final List<String> secondaryMuscles;
  final String equipment;
  final String level;
  final List<String> instructions;
  final List<String> tips;
  final String? mediaUrl;
  final String source;

  Json toJson() => {
        'id': id,
        'name': name,
        'primaryMuscle': primaryMuscle,
        'secondaryMuscles': secondaryMuscles,
        'equipment': equipment,
        'level': level,
        'instructions': instructions,
        'tips': tips,
        'mediaUrl': mediaUrl,
        'source': source,
      };
}

class RoutineExercise {
  const RoutineExercise({
    required this.id,
    required this.order,
    required this.exercise,
    required this.sets,
    required this.repsMin,
    required this.repsMax,
    required this.restSeconds,
    this.targetWeightKg,
    this.notes,
    this.durationS,
    this.pausedAt,
    this.pausedReason,
  });

  /// Una fila de un cambio "solo por hoy" (`today.override.rows`): viene como fila del borrador
  /// de la IA (`rowId` `ovr_…`, `restS`) y se usa igual que una del plan.
  factory RoutineExercise.fromOverride(Json j, int order) {
    final ex = asJson(j['exercise']);
    return RoutineExercise(
      id: str(j['rowId']) ?? '',
      order: order,
      exercise: Exercise(
        id: str(j['exerciseId']) ?? '',
        name: str(ex['name']) ?? '',
        primaryMuscle: str(ex['primaryMuscle']) ?? '',
        equipment: str(ex['equipment']) ?? 'otro',
        level: str(ex['level']) ?? 'principiante',
      ),
      sets: toInt(j['sets']) ?? 3,
      repsMin: toInt(j['repsMin']) ?? 0,
      repsMax: toInt(j['repsMax']) ?? 0,
      restSeconds: toInt(j['restS']) ?? 60,
      targetWeightKg: toDouble(j['targetWeightKg']),
      notes: str(j['notes']),
      durationS: toInt(j['durationS']),
    );
  }

  factory RoutineExercise.fromJson(Json j) => RoutineExercise(
        id: str(j['id']) ?? '',
        order: toInt(j['order']) ?? 0,
        exercise: Exercise.fromJson(asJson(j['exercise'])),
        sets: toInt(j['sets']) ?? 3,
        repsMin: toInt(j['repsMin']) ?? 8,
        repsMax: toInt(j['repsMax']) ?? 12,
        restSeconds: toInt(j['restSeconds']) ?? 90,
        targetWeightKg: toDouble(j['targetWeightKg']),
        notes: str(j['notes']),
        durationS: toInt(j['durationS']),
        pausedAt: str(j['pausedAt']),
        pausedReason: str(j['pausedReason']),
      );

  final String id;
  final int order;
  final Exercise exercise;
  final int sets;
  final int repsMin;
  final int repsMax;
  final int restSeconds;
  final double? targetWeightKg;
  final String? notes;

  /// Por tiempo (plancha "3 × 30 s"): las series se cuentan en segundos, no en repeticiones.
  final int? durationS;
  bool get timed => durationS != null && durationS! > 0;

  /// Pausado por el entrenador IA ante una señal de riesgo («dolor:rodilla»): no entra en la sesión
  /// ni en lo que se guarda hasta que lo reanude (con una serie menos la primera semana).
  final String? pausedAt;
  final String? pausedReason;
  bool get paused => pausedAt != null;

  /// «rodilla» de «dolor:rodilla».
  String? get pausedJoint {
    final r = pausedReason;
    if (r == null || !r.contains(':')) return null;
    return r.split(':').last;
  }

  String get repsLabel => timed ? '$durationS s' : (repsMin == repsMax ? '$repsMin' : '$repsMin–$repsMax');

  Json toJson() => {
        'id': id,
        'order': order,
        'exercise': exercise.toJson(),
        'sets': sets,
        'repsMin': repsMin,
        'repsMax': repsMax,
        'restSeconds': restSeconds,
        'targetWeightKg': targetWeightKg,
        'notes': notes,
        'durationS': durationS,
        'pausedAt': pausedAt,
        'pausedReason': pausedReason,
      };
}

class RoutineDay {
  const RoutineDay({
    required this.id,
    required this.name,
    required this.order,
    required this.exercises,
    this.paused = const [],
    this.estMinutes,
  });

  factory RoutineDay.fromJson(Json j) {
    final all = listOf(j['exercises'], RoutineExercise.fromJson)..sort((a, b) => a.order.compareTo(b.order));
    return RoutineDay(
      id: str(j['id']) ?? '',
      name: str(j['name']) ?? '',
      order: toInt(j['order']) ?? 0,
      exercises: [for (final e in all) if (!e.paused) e],
      paused: [for (final e in all) if (e.paused) e],
      estMinutes: toInt(j['estMinutes']),
    );
  }

  final String id;
  final String name;
  final int order;

  /// Lo que se entrena: sin lo pausado.
  final List<RoutineExercise> exercises;

  /// Lo pausado por una señal de riesgo: se muestra, no se entrena.
  final List<RoutineExercise> paused;

  /// Los minutos que calculó la API (`estimateDayMinutes`, el mismo número que ve el profesional).
  final int? estMinutes;

  /// Duración estimada: la de la API; sin ella, la misma cuenta que `estimateDayMinutes` (@easygym/shared): 3 s por
  /// repetición (o lo que dura la serie), más el descanso, más 5 min de entrada y transiciones.
  int get estimatedMinutes {
    if (estMinutes case final m? when m > 0) return m;
    if (exercises.isEmpty) return 0;
    var seconds = 0;
    for (final e in exercises) {
      seconds += e.sets * ((e.durationS ?? e.repsMax * 3) + e.restSeconds);
    }
    return (seconds / 60 + 5).round();
  }

  Json toJson() => {
    'id': id,
    'name': name,
    'order': order,
    'exercises': [...exercises, ...paused].map((e) => e.toJson()).toList(),
    'estMinutes': ?estMinutes,
  };
}

class Routine {
  const Routine({
    required this.id,
    required this.name,
    this.description,
    this.startDate,
    required this.createdByName,
    this.byAi = false,
    required this.days,
  });

  factory Routine.fromJson(Json j) {
    final days = listOf(j['days'], RoutineDay.fromJson)..sort((a, b) => a.order.compareTo(b.order));
    return Routine(
      id: str(j['id']) ?? '',
      name: str(j['name']) ?? '',
      description: str(j['description']),
      startDate: str(j['startDate']),
      createdByName: str(asJson(j['createdBy'])['name']) ?? '',
      byAi: str(asJson(j['createdBy'])['kind']) == 'ai',
      days: days,
    );
  }

  final String id;
  final String name;
  final String? description;
  final String? startDate;
  final String createdByName;

  /// La armó el entrenador IA del directo (`createdBy.kind: 'ai'`): su autor no es una persona.
  final bool byAi;
  final List<RoutineDay> days;

  RoutineDay? dayById(String? id) {
    for (final d in days) {
      if (d.id == id) return d;
    }
    return null;
  }

  Json toJson() => {
        'id': id,
        'name': name,
        'description': description,
        'startDate': startDate,
        'createdBy': {'name': createdByName, if (byAi) 'kind': 'ai'},
        'days': days.map((d) => d.toJson()).toList(),
      };
}

class WeekDay {
  const WeekDay({required this.date, required this.workedOut});
  final String date;
  final bool workedOut;
}

/// Lo que toca hoy y, si el profesional aprobó un cambio solo por hoy, sus filas.
class TodayPlan {
  const TodayPlan({required this.date, this.routineDayId, this.label, this.rows, this.minutes, this.rounds, this.restBetweenRoundsS});

  factory TodayPlan.fromJson(Json j) {
    final o = j['override'] is Map ? asJson(j['override']) : null;
    final rows = o == null ? null : listOf(o['rows'], (r) => r);
    return TodayPlan(
      date: str(j['date']) ?? '',
      routineDayId: str(j['routineDayId']),
      label: o == null ? null : str(o['label']),
      rows: rows == null ? null : [for (var i = 0; i < rows.length; i++) RoutineExercise.fromOverride(rows[i], i)],
      minutes: o == null ? null : toInt(o['minutes']),
      rounds: o == null ? null : toInt(o['rounds']),
      restBetweenRoundsS: o == null ? null : toInt(o['restBetweenRoundsS']),
    );
  }

  final String date;
  final String? routineDayId;

  /// "Con mancuernas · Día C · Cuerpo completo C".
  final String? label;
  final List<RoutineExercise>? rows;

  /// Del entrenador IA: "solo tengo 20 minutos" → circuito en vueltas (null en un cambio normal).
  final int? minutes;
  final int? rounds;
  final int? restBetweenRoundsS;

  /// Un cambio sin filas es descanso: la sesión pasó a otro día.
  bool get rest => rows != null && rows!.isEmpty;

  Json toJson() => {
        'date': date,
        'routineDayId': routineDayId,
        'override': rows == null
            ? null
            : {
                'label': label,
                'minutes': minutes,
                'rounds': rounds,
                'restBetweenRoundsS': restBetweenRoundsS,
                'rows': [
                  for (final r in rows!)
                    {
                      'rowId': r.id,
                      'exerciseId': r.exercise.id,
                      'exercise': {'name': r.exercise.name, 'primaryMuscle': r.exercise.primaryMuscle, 'equipment': r.exercise.equipment, 'level': r.exercise.level},
                      'sets': r.sets,
                      'repsMin': r.repsMin,
                      'repsMax': r.repsMax,
                      'restS': r.restSeconds,
                      'durationS': r.durationS,
                      'targetWeightKg': r.targetWeightKg,
                      'notes': r.notes,
                    },
                ],
              },
      };
}

class Plan {
  const Plan({this.routine, this.diet, this.nextDayId, this.streakDays = 0, this.week = const [], this.today});

  factory Plan.fromJson(Json j) => Plan(
        routine: j['routine'] is Map ? Routine.fromJson(asJson(j['routine'])) : null,
        diet: j['diet'] is Map ? Diet.fromJson(asJson(j['diet'])) : null,
        nextDayId: str(j['nextDayId']),
        streakDays: toInt(j['streakDays']) ?? 0,
        week: listOf(j['week'], (w) => WeekDay(date: str(w['date']) ?? '', workedOut: w['workedOut'] == true)),
        today: j['today'] is Map ? TodayPlan.fromJson(asJson(j['today'])) : null,
      );

  final Routine? routine;
  final Diet? diet;
  final String? nextDayId;
  final int streakDays;
  final List<WeekDay> week;

  final TodayPlan? today;

  /// El cambio solo por hoy, si es de hoy (al día siguiente deja de aplicarse sin hacer nada).
  TodayPlan? get override {
    final t = today;
    if (t == null || t.rows == null || t.rows!.isEmpty || t.date != dayKey(clock.now())) return null;
    return t;
  }

  /// El día con el cambio de hoy: mismo id (la sesión lo manda así) y las filas del cambio.
  /// Hoy es descanso: el entrenador IA movió la sesión («Descanso · tu Día A pasó al domingo»).
  TodayPlan? get restToday {
    final t = today;
    if (t == null || !t.rest || t.date != dayKey(clock.now())) return null;
    return t;
  }

  RoutineDay? get overrideDay {
    final o = override;
    if (o == null) return null;
    final base = routine?.dayById(o.routineDayId);
    return RoutineDay(id: o.routineDayId ?? base?.id ?? '', name: base?.name ?? o.label ?? '', order: base?.order ?? 0, exercises: o.rows!);
  }

  RoutineDay? get nextDay => overrideDay ?? routine?.dayById(nextDayId) ?? routine?.days.firstOrNull;

  /// Un día por id; el de hoy con su cambio, si lo tiene.
  RoutineDay? dayFor(String? id) {
    final o = overrideDay;
    if (o != null && o.id == id) return o;
    return routine?.dayById(id);
  }

  Json toJson() => {
        'routine': routine?.toJson(),
        'diet': diet?.toJson(),
        'nextDayId': nextDayId,
        'streakDays': streakDays,
        'week': week.map((w) => {'date': w.date, 'workedOut': w.workedOut}).toList(),
        'today': today?.toJson(),
      };
}

class PreviousSet {
  const PreviousSet({this.weightKg, this.reps});
  final double? weightKg;
  final int? reps;
}

class WorkoutSet {
  const WorkoutSet({
    this.id,
    required this.routineExerciseId,
    this.exerciseId,
    this.exerciseName = '',
    required this.setNumber,
    this.weightKg,
    this.reps,
    this.done = false,
    this.previous,
  });

  factory WorkoutSet.fromJson(Json j) {
    final prev = j['previous'];
    return WorkoutSet(
      id: str(j['id']),
      routineExerciseId: str(j['routineExerciseId']) ?? '',
      exerciseId: str(j['exerciseId']),
      exerciseName: str(j['exerciseName']) ?? '',
      setNumber: toInt(j['setNumber']) ?? 1,
      weightKg: toDouble(j['weightKg']),
      reps: toInt(j['reps']),
      done: j['done'] == true,
      previous: prev is Map ? PreviousSet(weightKg: toDouble(prev['weightKg']), reps: toInt(prev['reps'])) : null,
    );
  }

  final String? id;
  final String routineExerciseId;
  final String? exerciseId;

  /// El nombre que manda la API (un entrenamiento pasado se lee aunque la rutina haya cambiado).
  final String exerciseName;
  final int setNumber;
  final double? weightKg;
  final int? reps;
  final bool done;
  final PreviousSet? previous;

  WorkoutSet copyWith({double? weightKg, int? reps, bool? done, bool clearWeight = false, bool clearReps = false}) =>
      WorkoutSet(
        id: id,
        routineExerciseId: routineExerciseId,
        exerciseId: exerciseId,
        exerciseName: exerciseName,
        setNumber: setNumber,
        weightKg: clearWeight ? null : (weightKg ?? this.weightKg),
        reps: clearReps ? null : (reps ?? this.reps),
        done: done ?? this.done,
        previous: previous,
      );

  /// Lo que se manda en `PUT /api/workouts/:id/sets`.
  Json toPut() => {
        'routineExerciseId': routineExerciseId,
        'setNumber': setNumber,
        'weightKg': weightKg,
        'reps': reps,
        'done': done,
      };

  Json toJson() => {
        ...toPut(),
        'id': id,
        'exerciseId': exerciseId,
        if (exerciseName.isNotEmpty) 'exerciseName': exerciseName,
        'previous': previous == null ? null : {'weightKg': previous!.weightKg, 'reps': previous!.reps},
      };
}

class Workout {
  const Workout({
    required this.id,
    required this.routineDayId,
    required this.dayName,
    required this.startedAt,
    this.finishedAt,
    required this.sets,
  });

  factory Workout.fromJson(Json j) => Workout(
        id: str(j['id']) ?? '',
        routineDayId: str(j['routineDayId']) ?? '',
        dayName: str(j['dayName']) ?? '',
        startedAt: parseDate(j['startedAt']) ?? DateTime.now(),
        finishedAt: parseDate(j['finishedAt']),
        sets: listOf(j['sets'], WorkoutSet.fromJson),
      );

  final String id;
  final String routineDayId;
  final String dayName;
  final DateTime startedAt;
  final DateTime? finishedAt;
  final List<WorkoutSet> sets;

  Json toJson() => {
        'id': id,
        'routineDayId': routineDayId,
        'dayName': dayName,
        'startedAt': startedAt.toIso8601String(),
        'finishedAt': finishedAt?.toIso8601String(),
        'sets': sets.map((s) => s.toJson()).toList(),
      };
}

class ExerciseRecord {
  const ExerciseRecord({required this.weightKg, required this.reps, required this.date});
  final double weightKg;
  final int reps;
  final String date;
}

class ExerciseHistory {
  const ExerciseHistory({this.record});

  factory ExerciseHistory.fromJson(Json j) {
    final r = j['record'];
    return ExerciseHistory(
      record: r is Map
          ? ExerciseRecord(weightKg: toDoubleOr(r['weightKg']), reps: toInt(r['reps']) ?? 0, date: str(r['date']) ?? '')
          : null,
    );
  }

  final ExerciseRecord? record;
}

/// Lo que el cliente le pide a su profesional para hoy ("no tengo el equipo", "me duele algo").
/// Mientras espera no ve la alternativa de la IA: solo el estado y quién decide (docs/API-IA.md §7).
class ChangeRequest {
  const ChangeRequest({
    required this.id,
    required this.kind,
    required this.text,
    required this.date,
    required this.status,
    required this.professional,
    this.typicalMinutes,
    this.decidedBy,
    this.note,
    this.createdAt,
  });

  factory ChangeRequest.fromJson(Json j) {
    final pro = asJson(j['professional']);
    final decision = j['decision'] is Map ? asJson(j['decision']) : null;
    return ChangeRequest(
      id: str(j['id']) ?? '',
      kind: str(j['kind']) ?? 'other',
      text: str(j['text']) ?? '',
      date: str(j['date']) ?? '',
      status: str(j['status']) ?? 'waiting',
      professional: str(pro['name']) ?? '',
      typicalMinutes: toInt(pro['typicalResponseMinutes']),
      decidedBy: decision == null ? null : str(asJson(decision['by'])['name']),
      note: decision == null ? null : str(decision['note']),
      createdAt: parseDate(j['createdAt']),
    );
  }

  final String id;

  /// `equipment`, `pain`, `time` u `other`.
  final String kind;
  final String text;
  final String date;

  /// `preparing`, `waiting`, `approved`, `rejected`, `canceled` o `expired`.
  final String status;
  final String professional;
  final int? typicalMinutes;
  final String? decidedBy;
  final String? note;
  final DateTime? createdAt;

  bool get open => status == 'preparing' || status == 'waiting';
  String get professionalFirst => professional.split(' ').first;
}

