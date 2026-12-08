import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../data/workout_sync.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import 'exercise_sheet.dart';
import 'session_controller.dart';

class SessionScreen extends ConsumerStatefulWidget {
  const SessionScreen({super.key, required this.dayId});
  final String dayId;

  @override
  ConsumerState<SessionScreen> createState() => _SessionScreenState();
}

class _SessionScreenState extends ConsumerState<SessionScreen> {
  SessionController? _c;

  @override
  void dispose() {
    _c?.dispose();
    super.dispose();
  }

  SessionController _controllerFor(RoutineDay day, String orgId) {
    final existing = _c;
    if (existing != null && existing.day.id == day.id && existing.orgId == orgId) return existing;
    existing?.dispose();
    final c = SessionController(store: ref.read(servicesProvider).workouts, orgId: orgId, day: day);
    _c = c;
    c.open();
    _loadRecords(c);
    return c;
  }

  /// Récords previos de cada ejercicio; sin red se reintenta cada 20 s mientras la sesión está abierta.
  Future<void> _loadRecords(SessionController c) async {
    final training = ref.read(servicesProvider).training;
    final missing = c.day.exercises.map((e) => e.exercise.id).toSet().where((id) => !c.records.containsKey(id));
    var offline = false;
    for (final id in missing.toList()) {
      try {
        final h = await training.history(id);
        if (c.disposed) return;
        c.setRecord(id, h.record?.weightKg);
      } on ApiException catch (e) {
        if (e.offline) offline = true;
      }
    }
    if (offline && !c.disposed) {
      Timer(const Duration(seconds: 20), () {
        if (!c.disposed) _loadRecords(c);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final plan = ref.watch(planProvider);
    final orgId = ref.watch(activeOrgIdProvider);
    return Scaffold(
      body: SafeArea(
        child: AsyncBody<Plan>(
          value: plan,
          onRetry: () => ref.invalidate(planProvider),
          builder: (p) {
            final day = p.routine?.dayById(widget.dayId);
            if (day == null || orgId == null) {
              return Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('No encontramos ese día de la rutina.'),
                    TextButton(onPressed: () => context.go('/entreno'), child: const Text('Volver')),
                  ],
                ),
              );
            }
            final c = _controllerFor(day, orgId);
            return ListenableBuilder(
              listenable: c,
              builder: (context, _) => _SessionBody(c: c, trainerName: p.routine?.createdByName ?? ''),
            );
          },
        ),
      ),
    );
  }
}

class _SessionBody extends StatelessWidget {
  const _SessionBody({required this.c, required this.trainerName});
  final SessionController c;
  final String trainerName;

  @override
  Widget build(BuildContext context) {
    if (c.loading) return const Center(child: CircularProgressIndicator());
    if (c.workout == null) {
      return ErrorBox(error: Exception(c.error ?? ''), onRetry: c.open);
    }
    final re = c.current;
    final g = context.grays;
    return Column(
      children: [
        _Header(c: c),
        Expanded(
          child: ListView(
            key: const Key('session-list'),
            padding: const EdgeInsets.fromLTRB(18, 4, 18, 24),
            children: [
              if (c.pendingSync)
                const Padding(
                  padding: EdgeInsets.only(bottom: 10),
                  child: Notice(
                    key: Key('offline-notice'),
                    icon: Icons.cloud_off_rounded,
                    text: 'Sin conexión: tus series se guardan en el teléfono y se envían solas.',
                  ),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(re.exercise.name, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
                        const SizedBox(height: 2),
                        Muted('${re.sets} × ${re.repsLabel} reps · descanso ${re.restSeconds} s'),
                      ],
                    ),
                  ),
                  if (c.records[re.exercise.id] != null)
                    Container(
                      key: const Key('record-chip'),
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(12)),
                      child: Text(
                        'Récord ${decimal(c.records[re.exercise.id])} kg',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 4),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  key: const Key('exercise-info'),
                  style: TextButton.styleFrom(padding: EdgeInsets.zero),
                  onPressed: () => showExerciseSheet(context, re.exercise),
                  icon: const Icon(Icons.info_outline_rounded, size: 18),
                  label: const Text('Cómo se hace'),
                ),
              ),
              _SetsTable(c: c, re: re),
              if ((re.notes ?? '').isNotEmpty) ...[
                const SizedBox(height: 12),
                _TrainerNote(name: trainerName, note: re.notes!),
              ],
              const SizedBox(height: 16),
              _ExerciseList(c: c),
              const SizedBox(height: 16),
              FilledButton(
                key: const Key('finish-workout'),
                onPressed: () => _finish(context),
                child: const Text('Terminar sesión'),
              ),
            ],
          ),
        ),
        if (c.restEndsAt != null) _RestBar(c: c),
      ],
    );
  }

  Future<void> _finish(BuildContext context) async {
    final missing = c.workout!.sets.where((s) => !s.done).length;
    if (missing > 0) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('¿Terminar la sesión?'),
          content: Text(missing == 1 ? 'Te falta 1 serie.' : 'Te faltan $missing series.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Seguir')),
            TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Terminar')),
          ],
        ),
      );
      if (ok != true) return;
    }
    final summary = await c.finish();
    if (!context.mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isDismissible: false,
      enableDrag: false,
      isScrollControlled: true,
      builder: (context) => SummarySheet(summary: summary, dayName: c.day.name),
    );
    if (context.mounted) context.go('/hoy');
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.c});
  final SessionController c;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final total = c.day.exercises.length;
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 8, 18, 10),
      child: Column(
        children: [
          Row(
            children: [
              IconButton(
                tooltip: 'Volver',
                onPressed: () => context.canPop() ? context.pop() : context.go('/entreno'),
                icon: const Icon(Icons.arrow_back_rounded),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(c.day.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    Muted('Ejercicio ${c.exerciseIndex + 1} de $total', size: 12),
                  ],
                ),
              ),
              Text('${(c.progress * 100).round()} %', style: TextStyle(fontWeight: FontWeight.w700, color: b.primary)),
            ],
          ),
          const SizedBox(height: 8),
          Padding(
            padding: const EdgeInsets.only(left: 10),
            child: Row(
              children: [
                for (var i = 0; i < total; i++)
                  Expanded(
                    child: Container(
                      height: 6,
                      margin: const EdgeInsets.symmetric(horizontal: 2),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(3),
                        color: c.exerciseDone(c.day.exercises[i])
                            ? b.fill
                            : i == c.exerciseIndex
                                ? b.fill.withValues(alpha: 0.45)
                                : b.grays.track,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SetsTable extends StatelessWidget {
  const _SetsTable({required this.c, required this.re});
  final SessionController c;
  final RoutineExercise re;

  @override
  Widget build(BuildContext context) {
    final sets = c.setsOf(re);
    const header = TextStyle(fontSize: 12, fontWeight: FontWeight.w600);
    return Panel(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
      child: Column(
        children: [
          Row(
            children: [
              SizedBox(width: 40, child: Muted('Serie', size: 12)),
              Expanded(flex: 3, child: Muted('Anterior', size: 12)),
              const Expanded(flex: 3, child: Text('kg', style: header, textAlign: TextAlign.center)),
              const Expanded(flex: 3, child: Text('Reps', style: header, textAlign: TextAlign.center)),
              const SizedBox(width: 52),
            ],
          ),
          const SizedBox(height: 4),
          for (final s in sets) _SetRow(key: ValueKey('${re.id}:${s.setNumber}'), c: c, re: re, s: s),
        ],
      ),
    );
  }
}

class _SetRow extends StatelessWidget {
  const _SetRow({super.key, required this.c, required this.re, required this.s});
  final SessionController c;
  final RoutineExercise re;
  final WorkoutSet s;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = context.grays;
    final prev = s.previous;
    final record = c.isRecord(s, re);
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 3),
      padding: const EdgeInsets.symmetric(vertical: 4),
      decoration: BoxDecoration(
        color: s.done ? b.soft : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          SizedBox(
            width: 40,
            child: Center(child: Text('${s.setNumber}', style: const TextStyle(fontWeight: FontWeight.w700))),
          ),
          Expanded(
            flex: 3,
            child: record
                ? Row(
                    children: [
                      Icon(Icons.emoji_events_rounded, size: 16, color: b.primary),
                      const SizedBox(width: 2),
                      Flexible(
                        child: Text('Récord', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: b.primary)),
                      ),
                    ],
                  )
                : Muted(prev == null || prev.weightKg == null ? '–' : '${decimal(prev.weightKg)} × ${prev.reps ?? '–'}', size: 12),
          ),
          Expanded(
            flex: 3,
            child: _NumberField(
              key: Key('kg-${re.id}-${s.setNumber}'),
              value: s.weightKg,
              decimals: true,
              label: 'Peso de la serie ${s.setNumber}',
              onChanged: (v) => c.updateSet(re.id, s.setNumber, weightKg: v),
            ),
          ),
          Expanded(
            flex: 3,
            child: _NumberField(
              key: Key('reps-${re.id}-${s.setNumber}'),
              value: s.reps?.toDouble(),
              label: 'Repeticiones de la serie ${s.setNumber}',
              onChanged: (v) => c.updateSet(re.id, s.setNumber, reps: v?.round()),
            ),
          ),
          SizedBox(
            width: 52,
            child: Semantics(
              label: s.done ? 'Serie ${s.setNumber} hecha' : 'Marcar serie ${s.setNumber} como hecha',
              button: true,
              child: InkWell(
                key: Key('done-${re.id}-${s.setNumber}'),
                borderRadius: BorderRadius.circular(12),
                onTap: () {
                  HapticFeedback.selectionClick();
                  c.toggleDone(re.id, s.setNumber);
                },
                child: Container(
                  margin: const EdgeInsets.all(4),
                  height: 40,
                  decoration: BoxDecoration(
                    color: s.done ? b.fill : g.card,
                    border: Border.all(color: s.done ? b.fill : g.input),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(Icons.check_rounded, color: s.done ? b.fillForeground : g.mutedForeground),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _NumberField extends StatefulWidget {
  const _NumberField({super.key, required this.value, required this.onChanged, required this.label, this.decimals = false});
  final double? value;
  final ValueChanged<double?> onChanged;
  final String label;
  final bool decimals;

  @override
  State<_NumberField> createState() => _NumberFieldState();
}

class _NumberFieldState extends State<_NumberField> {
  late final _text = TextEditingController(text: _fmt(widget.value));
  final _focus = FocusNode();

  String _fmt(double? v) => v == null ? '' : decimal(v);

  @override
  void didUpdateWidget(_NumberField old) {
    super.didUpdateWidget(old);
    if (!_focus.hasFocus && _fmt(widget.value) != _text.text) _text.text = _fmt(widget.value);
  }

  @override
  void dispose() {
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: TextField(
          controller: _text,
          focusNode: _focus,
          textAlign: TextAlign.center,
          keyboardType: TextInputType.numberWithOptions(decimal: widget.decimals),
          inputFormatters: [FilteringTextInputFormatter.allow(RegExp(widget.decimals ? r'[0-9.,]' : r'[0-9]'))],
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
          decoration: InputDecoration(
            isDense: true,
            contentPadding: const EdgeInsets.symmetric(vertical: 10),
            semanticCounterText: widget.label,
          ),
          onChanged: (t) => widget.onChanged(double.tryParse(t.replaceAll(',', '.'))),
        ),
      );
}

class _TrainerNote extends StatelessWidget {
  const _TrainerNote({required this.name, required this.note});
  final String name;
  final String note;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final initials = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0]).join().toUpperCase();
    return Panel(
      key: const Key('trainer-note'),
      padding: const EdgeInsets.all(12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CircleAvatar(
            radius: 16,
            backgroundColor: g.secondary,
            child: Text(initials.isEmpty ? '?' : initials, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground)),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(text: '${name.isEmpty ? 'Tu entrenador' : name.split(' ').first}: ', style: const TextStyle(fontWeight: FontWeight.w700)),
                  TextSpan(text: note),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ExerciseList extends StatelessWidget {
  const _ExerciseList({required this.c});
  final SessionController c;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionTitle('Ejercicios de hoy'),
        for (var i = 0; i < c.day.exercises.length; i++)
          Builder(
            builder: (context) {
              final re = c.day.exercises[i];
              final sets = c.setsOf(re);
              final done = sets.where((s) => s.done).length;
              final selected = i == c.exerciseIndex;
              return Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Material(
                  color: selected ? b.soft : context.grays.card,
                  borderRadius: BorderRadius.circular(14),
                  child: ListTile(
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    onTap: () => c.selectExercise(i),
                    leading: Icon(
                      c.exerciseDone(re) ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                      color: c.exerciseDone(re) ? b.primary : context.grays.mutedForeground,
                    ),
                    title: Text(re.exercise.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                    trailing: Muted('$done/${sets.length}', size: 12),
                  ),
                ),
              );
            },
          ),
      ],
    );
  }
}

/// Descanso con cuenta regresiva; vibra al terminar.
class _RestBar extends StatefulWidget {
  const _RestBar({required this.c});
  final SessionController c;

  @override
  State<_RestBar> createState() => _RestBarState();
}

class _RestBarState extends State<_RestBar> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (widget.c.restEndsAt == null) return;
      if (widget.c.restRemaining <= 0) {
        HapticFeedback.vibrate();
        Future<void>.delayed(const Duration(milliseconds: 400), HapticFeedback.vibrate);
        widget.c.skipRest();
      } else {
        setState(() {});
      }
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final c = widget.c;
    final left = c.restRemaining;
    final progress = c.restTotal == 0 ? 0.0 : (left / c.restTotal).clamp(0.0, 1.0);
    return Container(
      key: const Key('rest-bar'),
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
      decoration: BoxDecoration(color: b.grays.foreground, borderRadius: BorderRadius.circular(20)),
      child: Row(
        children: [
          SizedBox(
            width: 40,
            height: 40,
            child: CircularProgressIndicator(value: progress, strokeWidth: 4, color: b.fill, backgroundColor: Colors.white24),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Descanso', style: TextStyle(color: b.grays.card.withValues(alpha: 0.7), fontSize: 12)),
                Text(clock(left), style: TextStyle(color: b.grays.card, fontSize: 22, fontWeight: FontWeight.w800)),
              ],
            ),
          ),
          TextButton(
            onPressed: () => c.addRest(15),
            style: TextButton.styleFrom(foregroundColor: b.grays.card),
            child: const Text('+15 s'),
          ),
          TextButton(
            key: const Key('skip-rest'),
            onPressed: c.skipRest,
            style: TextButton.styleFrom(foregroundColor: b.grays.card),
            child: const Text('Saltar'),
          ),
        ],
      ),
    );
  }
}

class SummarySheet extends StatelessWidget {
  const SummarySheet({super.key, required this.summary, required this.dayName});
  final WorkoutSummary summary;
  final String dayName;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    Widget stat(String value, String label) => Expanded(
          child: Column(
            children: [
              Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
              Muted(label, size: 12),
            ],
          ),
        );
    return SafeArea(
      child: SingleChildScrollView(
        key: const Key('summary'),
        padding: const EdgeInsets.fromLTRB(20, 24, 20, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Icon(Icons.celebration_rounded, size: 40, color: b.primary),
            const SizedBox(height: 8),
            const Text('¡Sesión terminada!', textAlign: TextAlign.center, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
            Muted(dayName, align: TextAlign.center),
            const SizedBox(height: 16),
            Row(
              children: [
                stat('${summary.minutes} min', 'Duración'),
                stat('${summary.setsDone}/${summary.setsTotal}', 'Series'),
                stat('${number(summary.volumeKg)} kg', 'Volumen'),
              ],
            ),
            if (summary.newRecords.isNotEmpty) ...[
              const SizedBox(height: 16),
              for (final r in summary.newRecords)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Notice(
                    kind: NoticeKind.brand,
                    icon: Icons.emoji_events_rounded,
                    text: 'Nuevo récord en ${r.name}: ${decimal(r.weightKg)} kg',
                  ),
                ),
            ],
            if (!summary.synced) ...[
              const SizedBox(height: 12),
              const Notice(icon: Icons.cloud_off_rounded, text: 'Quedó guardada en el teléfono. Se enviará cuando tengas conexión.'),
            ],
            const SizedBox(height: 16),
            FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Listo')),
          ],
        ),
      ),
    );
  }
}
