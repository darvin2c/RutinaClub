import 'dart:async';

import 'package:clock/clock.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../data/workout_sync.dart';
import '../../models/training.dart';

/// Estado de una sesión en pantalla: series, ejercicio actual, descanso y sincronización.
class SessionController extends ChangeNotifier {
  SessionController({required this.store, required this.orgId, required this.day, DateTime Function()? now})
      : now = now ?? clock.now;

  final WorkoutStore store;
  final String orgId;
  final RoutineDay day;
  final DateTime Function() now;

  ActiveWorkout? workout;
  String? error;
  bool loading = true;

  /// Hay cambios guardados solo en el teléfono.
  bool pendingSync = false;

  /// El último intento de envío falló (sin red): recién ahí se avisa. Mientras un envío va en
  /// camino con red no se muestra nada, para que el aviso no parpadee en cada serie.
  bool offline = false;
  bool _syncing = false;
  bool _again = false;
  Timer? _retry;

  int exerciseIndex = 0;

  /// Récord previo por ejercicio (id del ejercicio → kg).
  final Map<String, double?> records = {};

  DateTime? restEndsAt;
  int restTotal = 0;

  RoutineExercise get current => day.exercises[exerciseIndex];

  List<WorkoutSet> setsOf(RoutineExercise re) =>
      (workout?.sets ?? const <WorkoutSet>[]).where((s) => s.routineExerciseId == re.id).toList();

  bool exerciseDone(RoutineExercise re) {
    final sets = setsOf(re);
    return sets.isNotEmpty && sets.every((s) => s.done);
  }

  double get progress {
    final sets = workout?.sets ?? const [];
    if (sets.isEmpty) return 0;
    return sets.where((s) => s.done).length / sets.length;
  }

  /// Abre la sesión guardada de este día o empieza una nueva.
  Future<void> open() async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final saved = await store.load(orgId);
      if (saved != null && saved.routineDayId == day.id && saved.finishedAt == null) {
        workout = saved;
      } else {
        if (saved != null && saved.needsSync) await _trySync(saved);
        workout = await store.start(orgId, day);
      }
      pendingSync = workout!.needsSync;
      final firstOpen = day.exercises.indexWhere((e) => !exerciseDone(e));
      exerciseIndex = firstOpen < 0 ? 0 : firstOpen;
      if (pendingSync) unawaited(sync());
    } on ApiException catch (e) {
      error = e.message;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> _trySync(ActiveWorkout w) async {
    try {
      await store.sync(w);
    } on ApiException {
      // Una sesión vieja que la API rechaza no debe trabar la nueva.
    }
  }

  void selectExercise(int index) {
    exerciseIndex = index.clamp(0, day.exercises.length - 1);
    notifyListeners();
  }

  void setRecord(String exerciseId, double? kg) {
    records[exerciseId] = kg;
    notifyListeners();
  }

  void updateSet(String routineExerciseId, int setNumber, {double? weightKg, int? reps}) {
    _replace(routineExerciseId, setNumber, (s) => s.copyWith(weightKg: weightKg, reps: reps));
  }

  /// Marca o desmarca una serie. Al marcarla empieza el descanso.
  void toggleDone(String routineExerciseId, int setNumber) {
    final w = workout;
    if (w == null) return;
    final s = w.sets.firstWhere((s) => s.routineExerciseId == routineExerciseId && s.setNumber == setNumber);
    final done = !s.done;
    _replace(routineExerciseId, setNumber, (s) => s.copyWith(done: done));
    if (done) {
      final re = day.exercises.firstWhere((e) => e.id == routineExerciseId);
      startRest(re.restSeconds);
      if (exerciseDone(re)) {
        final next = day.exercises.indexWhere((e) => !exerciseDone(e));
        if (next >= 0) exerciseIndex = next;
      }
    }
    notifyListeners();
  }

  void _replace(String routineExerciseId, int setNumber, WorkoutSet Function(WorkoutSet) change) {
    final w = workout;
    if (w == null) return;
    w.sets = [
      for (final s in w.sets)
        if (s.routineExerciseId == routineExerciseId && s.setNumber == setNumber) change(s) else s,
    ];
    w.dirty = true;
    pendingSync = true;
    notifyListeners();
    unawaited(store.save(w).then((_) => sync()));
  }

  /// ¿Esta serie supera el récord?
  bool isRecord(WorkoutSet s, RoutineExercise re) {
    final record = records[re.exercise.id];
    return s.done && record != null && (s.weightKg ?? 0) > record && (s.reps ?? 0) >= 1;
  }

  void startRest(int seconds) {
    if (seconds <= 0) return;
    restTotal = seconds;
    restEndsAt = now().add(Duration(seconds: seconds));
    notifyListeners();
  }

  void addRest(int seconds) {
    if (restEndsAt == null) return;
    restEndsAt = restEndsAt!.add(Duration(seconds: seconds));
    restTotal += seconds;
    notifyListeners();
  }

  void skipRest() {
    restEndsAt = null;
    notifyListeners();
  }

  int get restRemaining => restEndsAt == null ? 0 : restEndsAt!.difference(now()).inMilliseconds ~/ 1000 + 1;

  /// Manda lo pendiente; sin red reintenta solo cada 20 s.
  Future<void> sync() async {
    final w = workout;
    if (w == null) return;
    if (_syncing) {
      _again = true;
      return;
    }
    _syncing = true;
    try {
      do {
        _again = false;
        final ok = await store.sync(w);
        offline = !ok;
        pendingSync = !ok || w.needsSync;
      } while (_again);
      if (pendingSync) {
        _retry?.cancel();
        _retry = Timer(const Duration(seconds: 20), sync);
      }
    } on ApiException catch (e) {
      error = e.message;
    } finally {
      _syncing = false;
      notifyListeners();
    }
  }

  Future<WorkoutSummary> finish() async {
    final w = workout!;
    restEndsAt = null;
    var synced = false;
    try {
      synced = await store.finish(w);
    } on ApiException catch (e) {
      error = e.message;
    }
    pendingSync = !synced;
    offline = !synced;
    if (!synced) {
      _retry?.cancel();
      _retry = Timer(const Duration(seconds: 20), sync);
    }
    notifyListeners();
    return WorkoutSummary.of(w, day, records, synced: synced);
  }

  bool disposed = false;

  @override
  void notifyListeners() {
    if (!disposed) super.notifyListeners();
  }

  @override
  void dispose() {
    disposed = true;
    _retry?.cancel();
    super.dispose();
  }
}
