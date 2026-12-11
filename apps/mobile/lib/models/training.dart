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
  });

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
      };
}

class RoutineDay {
  const RoutineDay({required this.id, required this.name, required this.order, required this.exercises});

  factory RoutineDay.fromJson(Json j) {
    final exercises = listOf(j['exercises'], RoutineExercise.fromJson)..sort((a, b) => a.order.compareTo(b.order));
    return RoutineDay(
      id: str(j['id']) ?? '',
      name: str(j['name']) ?? '',
      order: toInt(j['order']) ?? 0,
      exercises: exercises,
    );
  }

  final String id;
  final String name;
  final int order;
  final List<RoutineExercise> exercises;

  /// Duración estimada: 40 s por serie más el descanso.
  int get estimatedMinutes {
    var seconds = 0;
    for (final e in exercises) {
      seconds += e.sets * (40 + e.restSeconds);
    }
    return (seconds / 60).round();
  }

  Json toJson() => {'id': id, 'name': name, 'order': order, 'exercises': exercises.map((e) => e.toJson()).toList()};
}

class Routine {
  const Routine({
    required this.id,
    required this.name,
    this.description,
    this.startDate,
    required this.createdByName,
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
      days: days,
    );
  }

  final String id;
  final String name;
  final String? description;
  final String? startDate;
  final String createdByName;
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
        'createdBy': {'name': createdByName},
        'days': days.map((d) => d.toJson()).toList(),
      };
}

class WeekDay {
  const WeekDay({required this.date, required this.workedOut});
  final String date;
  final bool workedOut;
}

class Plan {
  const Plan({this.routine, this.diet, this.nextDayId, this.streakDays = 0, this.week = const []});

  factory Plan.fromJson(Json j) => Plan(
        routine: j['routine'] is Map ? Routine.fromJson(asJson(j['routine'])) : null,
        diet: j['diet'] is Map ? Diet.fromJson(asJson(j['diet'])) : null,
        nextDayId: str(j['nextDayId']),
        streakDays: toInt(j['streakDays']) ?? 0,
        week: listOf(j['week'], (w) => WeekDay(date: str(w['date']) ?? '', workedOut: w['workedOut'] == true)),
      );

  final Routine? routine;
  final Diet? diet;
  final String? nextDayId;
  final int streakDays;
  final List<WeekDay> week;

  RoutineDay? get nextDay => routine?.dayById(nextDayId) ?? routine?.days.firstOrNull;

  Json toJson() => {
        'routine': routine?.toJson(),
        'diet': diet?.toJson(),
        'nextDayId': nextDayId,
        'streakDays': streakDays,
        'week': week.map((w) => {'date': w.date, 'workedOut': w.workedOut}).toList(),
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
