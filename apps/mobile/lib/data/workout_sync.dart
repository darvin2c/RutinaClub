import 'dart:math' as math;

import 'package:clock/clock.dart';

import '../core/api/api_client.dart';
import '../core/storage/stores.dart';
import '../models/json.dart';
import '../models/training.dart';
import 'repositories.dart';

/// Una sesión de entrenamiento en curso, guardada en el teléfono. Sobrevive a quedarse sin red
/// (y a cerrar la app): cada cambio se guarda local y se manda a la API cuando se puede.
class ActiveWorkout {
  ActiveWorkout({
    required this.localId,
    this.serverId,
    required this.orgId,
    required this.routineDayId,
    required this.dayName,
    required this.startedAt,
    this.finishedAt,
    required this.sets,
    this.dirty = false,
    this.finishPending = false,
  });

  factory ActiveWorkout.fromJson(Json j) => ActiveWorkout(
        localId: str(j['localId']) ?? '',
        serverId: str(j['serverId']),
        orgId: str(j['orgId']) ?? '',
        routineDayId: str(j['routineDayId']) ?? '',
        dayName: str(j['dayName']) ?? '',
        startedAt: parseDate(j['startedAt']) ?? DateTime.now(),
        finishedAt: parseDate(j['finishedAt']),
        sets: listOf(j['sets'], WorkoutSet.fromJson),
        dirty: j['dirty'] == true,
        finishPending: j['finishPending'] == true,
      );

  final String localId;
  String? serverId;
  final String orgId;
  final String routineDayId;
  final String dayName;
  final DateTime startedAt;
  DateTime? finishedAt;
  List<WorkoutSet> sets;

  /// Hay series que la API todavía no tiene.
  bool dirty;

  /// Se terminó en el teléfono y falta avisarle a la API.
  bool finishPending;

  bool get needsSync => serverId == null || dirty || finishPending;

  Json toJson() => {
        'localId': localId,
        'serverId': serverId,
        'orgId': orgId,
        'routineDayId': routineDayId,
        'dayName': dayName,
        'startedAt': startedAt.toIso8601String(),
        'finishedAt': finishedAt?.toIso8601String(),
        'sets': sets.map((s) => s.toJson()).toList(),
        'dirty': dirty,
        'finishPending': finishPending,
      };
}

/// Las series de un día: las de la API si vienen, completadas con la rutina, y con peso y
/// repeticiones prellenados con la vez anterior (la API prellena con el objetivo).
List<WorkoutSet> buildSets(RoutineDay day, List<WorkoutSet> fromServer, Map<String, PreviousSet> lastLocal) {
  final out = <WorkoutSet>[];
  for (final re in day.exercises) {
    final count = math.max(re.sets, fromServer.where((s) => s.routineExerciseId == re.id).length);
    for (var n = 1; n <= count; n++) {
      final server = fromServer.where((s) => s.routineExerciseId == re.id && s.setNumber == n).firstOrNull;
      final previous = server?.previous ?? lastLocal['${re.id}:$n'];
      out.add(
        WorkoutSet(
          id: server?.id,
          routineExerciseId: re.id,
          exerciseId: server?.exerciseId ?? re.exercise.id,
          setNumber: n,
          // Lo hecho manda; si no, la vez anterior; si no hay, el objetivo de la rutina.
          weightKg: (server?.done ?? false)
              ? server!.weightKg
              : previous?.weightKg ?? server?.weightKg ?? re.targetWeightKg,
          reps: (server?.done ?? false) ? server!.reps : previous?.reps ?? server?.reps ?? (re.timed ? re.durationS : re.repsMax),
          done: server?.done ?? false,
          previous: previous,
        ),
      );
    }
  }
  return out;
}

class WorkoutStore {
  WorkoutStore(this.repo, this.store, {DateTime Function()? now}) : now = now ?? clock.now;

  final TrainingRepository repo;
  final KeyValueStore store;
  final DateTime Function() now;

  String _activeKey(String orgId) => 'workout.active.$orgId';
  String _lastKey(String orgId) => 'workout.last.$orgId';

  Future<ActiveWorkout?> load(String orgId) async {
    final j = await store.readJson(_activeKey(orgId));
    return j == null ? null : ActiveWorkout.fromJson(j);
  }

  Future<void> save(ActiveWorkout w) => store.writeJson(_activeKey(w.orgId), w.toJson());

  Future<void> clear(String orgId) => store.write(_activeKey(orgId), null);

  /// Lo último hecho por serie (`routineExerciseId:setNumber`), para prellenar sin red.
  Future<Map<String, PreviousSet>> lastValues(String orgId) async {
    final j = await store.readJson(_lastKey(orgId)) ?? {};
    return j.map((k, v) {
      final m = asJson(v);
      return MapEntry(k, PreviousSet(weightKg: toDouble(m['weightKg']), reps: toInt(m['reps'])));
    });
  }

  Future<void> _rememberLast(ActiveWorkout w) => rememberSets(w.orgId, w.sets);

  /// Guarda las series hechas como «la vez anterior» (sin red, la próxima sesión se prellena con esto).
  Future<void> rememberSets(String orgId, List<WorkoutSet> sets) async {
    final j = await store.readJson(_lastKey(orgId)) ?? {};
    for (final s in sets.where((s) => s.done)) {
      j['${s.routineExerciseId}:${s.setNumber}'] = {'weightKg': s.weightKg, 'reps': s.reps};
    }
    await store.writeJson(_lastKey(orgId), j);
  }

  /// Empieza un día. Sin red, la sesión empieza igual en el teléfono y se crea en la API después.
  Future<ActiveWorkout> start(String orgId, RoutineDay day) async {
    final last = await lastValues(orgId);
    Workout? server;
    try {
      server = await repo.startWorkout(day.id);
    } on ApiException catch (e) {
      if (!e.offline) rethrow;
    }
    final w = ActiveWorkout(
      localId: 'local-${now().microsecondsSinceEpoch}',
      serverId: server?.id,
      orgId: orgId,
      routineDayId: day.id,
      dayName: day.name,
      startedAt: server?.startedAt ?? now(),
      sets: buildSets(day, server?.sets ?? const [], last),
      dirty: server == null,
    );
    await save(w);
    return w;
  }

  /// Manda lo pendiente. Devuelve true si la API quedó al día; false si no hay red (queda guardado).
  Future<bool> sync(ActiveWorkout w) async {
    try {
      if (w.serverId == null) {
        final created = await repo.startWorkout(w.routineDayId);
        w.serverId = created.id;
        w.dirty = true;
        await save(w);
      }
      if (w.dirty) {
        await repo.saveSets(w.serverId!, w.sets);
        w.dirty = false;
        await save(w);
      }
      if (w.finishPending) {
        await repo.finish(w.serverId!);
        w.finishPending = false;
        await _rememberLast(w);
        await clear(w.orgId);
      }
      return true;
    } on ApiException catch (e) {
      if (e.offline) return false;
      rethrow;
    }
  }

  /// Termina en el teléfono y trata de avisarle a la API.
  Future<bool> finish(ActiveWorkout w) async {
    w.finishedAt = now();
    w.finishPending = true;
    await save(w);
    return sync(w);
  }
}

/// El resumen al terminar.
class WorkoutSummary {
  const WorkoutSummary({
    required this.minutes,
    required this.setsDone,
    required this.setsTotal,
    required this.volumeKg,
    required this.newRecords,
    required this.synced,
  });

  final int minutes;
  final int setsDone;
  final int setsTotal;
  final double volumeKg;
  final List<({String name, double weightKg})> newRecords;
  final bool synced;

  static WorkoutSummary of(
    ActiveWorkout w,
    RoutineDay day,
    Map<String, double?> records, {
    required bool synced,
  }) {
    final done = w.sets.where((s) => s.done).toList();
    final volume = done.fold<double>(0, (sum, s) => sum + (s.weightKg ?? 0) * (s.reps ?? 0));
    final newRecords = <({String name, double weightKg})>[];
    for (final re in day.exercises) {
      final best = done
          .where((s) => s.routineExerciseId == re.id && (s.reps ?? 0) >= 1 && s.weightKg != null)
          .map((s) => s.weightKg!)
          .fold<double?>(null, (a, b) => a == null || b > a ? b : a);
      final record = records[re.exercise.id];
      if (best != null && record != null && best > record) {
        newRecords.add((name: re.exercise.name, weightKg: best));
      }
    }
    final end = w.finishedAt ?? clock.now();
    return WorkoutSummary(
      minutes: math.max(1, end.difference(w.startedAt).inMinutes),
      setsDone: done.length,
      setsTotal: w.sets.length,
      volumeKg: volume,
      newRecords: newRecords,
      synced: synced,
    );
  }
}
