import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../models/json.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../progress/checkin_screen.dart' show measureFormatter;
import 'workout_tab.dart' show savedWorkoutProvider;

/// Un entrenamiento ya terminado: corregir peso y repeticiones de cada serie, marcar o quitar series,
/// agregar una que faltó, o borrarlo entero. Récords, racha y cumplimiento se recalculan solos.
class WorkoutEditScreen extends ConsumerStatefulWidget {
  const WorkoutEditScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<WorkoutEditScreen> createState() => _WorkoutEditScreenState();
}

/// Una serie en edición, con sus campos.
class _Row {
  _Row(this.base)
      : weight = TextEditingController(text: base.weightKg == null ? '' : decimal(base.weightKg)),
        reps = TextEditingController(text: base.reps?.toString() ?? ''),
        done = base.done;
  final WorkoutSet base;
  final TextEditingController weight;
  final TextEditingController reps;
  bool done;

  WorkoutSet get value {
    final w = double.tryParse(weight.text.trim().replaceAll(',', '.'));
    final r = int.tryParse(reps.text.trim());
    return WorkoutSet(
      routineExerciseId: base.routineExerciseId,
      exerciseId: base.exerciseId,
      exerciseName: base.exerciseName,
      setNumber: base.setNumber,
      weightKg: w,
      reps: r,
      done: done,
    );
  }

  bool get changed {
    final v = value;
    return v.weightKg != base.weightKg || v.reps != base.reps || v.done != base.done;
  }

  void dispose() {
    weight.dispose();
    reps.dispose();
  }
}

class _WorkoutEditScreenState extends ConsumerState<WorkoutEditScreen> {
  Workout? _workout;
  Object? _loadError;

  /// Por ejercicio (en el orden de la sesión), sus series.
  final List<(String reId, String name, List<_Row> rows)> _groups = [];
  int _initialCount = 0;
  bool _busy = false;
  bool _deleting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final g in _groups) {
      for (final r in g.$3) {
        r.dispose();
      }
    }
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final w = await ref.read(servicesProvider).training.workout(widget.id);
      // Sin nombre de la API (una versión anterior): el de la rutina, si el ejercicio sigue en ella.
      final names = <String, String>{
        for (final d in ref.read(planProvider).value?.routine?.days ?? const <RoutineDay>[])
          for (final e in [...d.exercises, ...d.paused]) e.id: e.exercise.name,
      };
      if (!mounted) return;
      setState(() {
        _workout = w;
        _loadError = null;
        for (final s in w.sets) {
          final i = _groups.indexWhere((g) => g.$1 == s.routineExerciseId);
          if (i < 0) {
            final name = s.exerciseName.isNotEmpty ? s.exerciseName : names[s.routineExerciseId] ?? 'Ejercicio';
            _groups.add((s.routineExerciseId, name, [_Row(s)]));
          } else {
            _groups[i].$3.add(_Row(s));
          }
        }
        _initialCount = w.sets.length;
      });
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  int get _count => _groups.fold(0, (a, g) => a + g.$3.length);

  bool get _dirty => _count != _initialCount || _groups.any((g) => g.$3.any((r) => r.changed));

  void _addSet(int gi) {
    final rows = _groups[gi].$3;
    final last = rows.last.value;
    final next = rows.map((r) => r.base.setNumber).fold(0, (a, b) => a > b ? a : b) + 1;
    setState(() {
      rows.add(
        _Row(
          WorkoutSet(
            routineExerciseId: last.routineExerciseId,
            exerciseId: last.exerciseId,
            exerciseName: last.exerciseName,
            setNumber: next,
            weightKg: last.weightKg,
            reps: last.reps,
            done: true,
          ),
        ),
      );
    });
  }

  void _removeSet(int gi, int ri) {
    HapticFeedback.selectionClick();
    setState(() {
      _groups[gi].$3.removeAt(ri).dispose();
      if (_groups[gi].$3.isEmpty) _groups.removeAt(gi);
    });
  }

  void _refresh() {
    ref
      ..invalidate(recentWorkoutsProvider)
      ..invalidate(progressProvider)
      ..invalidate(planProvider);
  }

  Future<void> _save() async {
    FocusManager.instance.primaryFocus?.unfocus();
    if (!_dirty) {
      context.pop();
      return;
    }
    if (_count == 0) {
      HapticFeedback.heavyImpact();
      setState(() => _error = 'Así no quedaría ninguna serie. Si no entrenaste, bórralo abajo.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final sets = [for (final g in _groups) for (final r in g.$3) r.value];
      await ref.read(servicesProvider).training.saveSets(widget.id, sets, replace: true);
      await _forgetLocal(corrected: sets);
      _refresh();
      HapticFeedback.mediumImpact();
      if (mounted) {
        context.toast('Entrenamiento corregido');
        context.pop();
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  /// Si este entrenamiento sigue guardado en el teléfono (esperando enviarse), se olvida: al reenviarlo pisaría lo
  /// corregido. Lo corregido pasa a ser «la vez anterior» para cuando se entrena sin red.
  Future<void> _forgetLocal({List<WorkoutSet>? corrected}) async {
    final orgId = ref.read(activeOrgIdProvider);
    if (orgId == null) return;
    final store = ref.read(servicesProvider).workouts;
    if ((await store.load(orgId))?.serverId == widget.id) await store.clear(orgId);
    if (corrected != null) await store.rememberSets(orgId, corrected);
    ref.invalidate(savedWorkoutProvider);
  }

  Future<void> _delete() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final ok = await showConfirmSheet(
      context,
      title: '¿Borrar entrenamiento?',
      message: 'Se borran todas sus series; tus récords, tu racha y tu cumplimiento se recalculan. No se puede deshacer.',
      confirm: 'Borrar',
      cancel: 'Cancelar',
      icon: Icons.delete_outline_rounded,
      danger: true,
    );
    if (!ok || !mounted) return;
    setState(() {
      _deleting = true;
      _error = null;
    });
    try {
      await ref.read(servicesProvider).training.deleteWorkout(widget.id);
      await _forgetLocal();
      _refresh();
      HapticFeedback.mediumImpact();
      if (mounted) {
        context.toast('Entrenamiento borrado');
        context.pop();
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _deleting = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  Future<void> _leave() async {
    FocusManager.instance.primaryFocus?.unfocus();
    if (_dirty && !_busy) {
      final ok = await showConfirmSheet(
        context,
        title: '¿Descartar los cambios?',
        message: 'El entrenamiento queda como estaba.',
        confirm: 'Descartar',
        cancel: 'Seguir editando',
        icon: Icons.delete_outline_rounded,
      );
      if (!ok || !mounted) return;
    }
    if (mounted) context.pop();
  }

  @override
  Widget build(BuildContext context) {
    final w = _workout;
    final top = MediaQuery.paddingOf(context).top;
    return PopScope(
      canPop: !_dirty || _busy || _deleting,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _leave();
      },
      child: GestureDetector(
        behavior: HitTestBehavior.translucent,
        excludeFromSemantics: true,
        onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
        child: Scaffold(
          backgroundColor: Colors.transparent,
          body: BrandBackdrop(
            child: ListView(
              key: const Key('workout-edit-list'),
              padding: EdgeInsets.fromLTRB(20, top + 8, 20, 28 + MediaQuery.paddingOf(context).bottom),
              children: [
                Row(children: [RoundIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Volver', size: 42, onTap: _leave)]),
                const SizedBox(height: 10),
                ScreenTitle(
                  eyebrow: w == null ? null : weekdayDate(dayKey(w.startedAt)),
                  title: w == null ? 'Entrenamiento' : w.dayName,
                  subtitle: 'Corrige el peso y las repeticiones, o quita lo que no hiciste.',
                ),
                const SizedBox(height: 18),
                if (_loadError != null)
                  Notice(
                    text: ApiException.from(_loadError!).message,
                    kind: NoticeKind.danger,
                    icon: Icons.error_outline_rounded,
                  )
                else if (w == null)
                  const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator()))
                else ...[
                  for (final (gi, g) in _groups.indexed)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: _ExerciseCard(
                        name: g.$2,
                        rows: g.$3,
                        onChanged: () => setState(() {}),
                        onRemove: (ri) => _removeSet(gi, ri),
                        onAdd: () => _addSet(gi),
                      ),
                    ),
                  if (_groups.isEmpty)
                    const Notice(
                      icon: Icons.info_outline_rounded,
                      text: 'Quitaste todas las series. Si no entrenaste ese día, borra el entrenamiento.',
                    ),
                  AnimatedSize(
                    duration: const Duration(milliseconds: 260),
                    child: _error == null
                        ? const SizedBox(width: double.infinity)
                        : Padding(
                            padding: const EdgeInsets.only(top: 12),
                            child: Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
                          ),
                  ),
                  const SizedBox(height: 18),
                  BrandButton(
                    key: const Key('workout-edit-save'),
                    icon: Icons.check_rounded,
                    label: 'Guardar cambios',
                    busy: _busy,
                    onTap: _deleting ? null : _save,
                  ),
                  const SizedBox(height: 10),
                  BrandButton(
                    key: const Key('workout-edit-delete'),
                    icon: Icons.delete_outline_rounded,
                    label: 'Borrar entrenamiento',
                    secondary: true,
                    busy: _deleting,
                    onTap: _busy ? null : _delete,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Un ejercicio con sus series: hecha o no, kg, repeticiones y quitar; abajo, agregar una.
class _ExerciseCard extends StatelessWidget {
  const _ExerciseCard({
    required this.name,
    required this.rows,
    required this.onChanged,
    required this.onRemove,
    required this.onAdd,
  });
  final String name;
  final List<_Row> rows;
  final VoidCallback onChanged;
  final ValueChanged<int> onRemove;
  final VoidCallback onAdd;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Surface(
      padding: const EdgeInsets.fromLTRB(16, 14, 8, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: Text(name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, letterSpacing: -0.2)),
          ),
          const SizedBox(height: 8),
          for (final (ri, r) in rows.indexed)
            Padding(
              key: ObjectKey(r),
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  Semantics(
                    button: true,
                    checked: r.done,
                    label: 'Serie ${ri + 1} hecha',
                    child: InkWell(
                      key: Key('set-done-${r.base.routineExerciseId}-${r.base.setNumber}'),
                      customBorder: const CircleBorder(),
                      onTap: () {
                        HapticFeedback.selectionClick();
                        r.done = !r.done;
                        onChanged();
                      },
                      child: SizedBox(
                        width: 40,
                        height: 44,
                        child: Center(
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 180),
                            width: 26,
                            height: 26,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              gradient: r.done ? b.heroGradient : null,
                              border: r.done ? null : Border.all(color: g.border, width: 2),
                            ),
                            child: r.done ? Icon(Icons.check_rounded, size: 16, color: b.fillForeground) : null,
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  Expanded(
                    child: _NumberField(
                      key: Key('set-kg-${r.base.routineExerciseId}-${r.base.setNumber}'),
                      controller: r.weight,
                      unit: 'kg',
                      decimal: true,
                      onChanged: onChanged,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _NumberField(
                      key: Key('set-reps-${r.base.routineExerciseId}-${r.base.setNumber}'),
                      controller: r.reps,
                      unit: 'reps',
                      onChanged: onChanged,
                    ),
                  ),
                  IconButton(
                    key: Key('set-remove-${r.base.routineExerciseId}-${r.base.setNumber}'),
                    tooltip: 'Quitar serie ${ri + 1}',
                    icon: Icon(Icons.close_rounded, color: g.mutedForeground),
                    onPressed: () => onRemove(ri),
                  ),
                ],
              ),
            ),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: onAdd,
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text('Agregar serie'),
            ),
          ),
        ],
      ),
    );
  }
}

class _NumberField extends StatelessWidget {
  const _NumberField({super.key, required this.controller, required this.unit, this.decimal = false, required this.onChanged});
  final TextEditingController controller;
  final String unit;
  final bool decimal;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return TextField(
      controller: controller,
      keyboardType: TextInputType.numberWithOptions(decimal: decimal),
      inputFormatters: [decimal ? measureFormatter : FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(5)],
      textAlign: TextAlign.center,
      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
      decoration: InputDecoration(
        isDense: true,
        hintText: '–',
        suffixText: unit,
        suffixStyle: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
        filled: true,
        fillColor: g.secondary,
        contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      ),
      onChanged: (_) => onChanged(),
    );
  }
}
