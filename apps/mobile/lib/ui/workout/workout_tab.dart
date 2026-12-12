import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../data/workout_sync.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/mode.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../direct/coach_screen.dart' show requestCoachPlan;
import '../fx/kit.dart';
import '../shell.dart';
import 'exercise_sheet.dart';

/// Una sesión guardada en el teléfono para la organización activa (sin terminar o sin enviar).
final savedWorkoutProvider = FutureProvider<ActiveWorkout?>((ref) async {
  final orgId = ref.watch(activeOrgIdProvider);
  if (orgId == null) return null;
  final store = ref.read(servicesProvider).workouts;
  final saved = await store.load(orgId);
  if (saved != null && saved.finishedAt != null && saved.needsSync) {
    try {
      await store.sync(saved);
    } on ApiException {
      // Se reintenta la próxima vez.
    }
    return store.load(orgId);
  }
  return saved;
});

/// Abre la sesión de un día y, al volver, refresca lo guardado y el plan (siguiente día, racha).
Future<void> openSession(BuildContext context, WidgetRef ref, String dayId) async {
  await context.push('/entreno/sesion/$dayId');
  ref
    ..invalidate(savedWorkoutProvider)
    ..invalidate(planProvider);
}

class WorkoutTab extends ConsumerWidget {
  const WorkoutTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final plan = ref.watch(planProvider);
    final saved = ref.watch(savedWorkoutProvider).value;
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(planProvider);
        ref.invalidate(savedWorkoutProvider);
      },
      child: ListView(
        padding: const EdgeInsets.only(bottom: 24),
        children: [
          const TopBar(),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 10, 18, 0),
            child: AsyncBody<Plan>(
              value: plan,
              onRetry: () => ref.invalidate(planProvider),
              builder: (p) {
                final routine = p.routine;
                if (routine == null) {
                  return ref.watch(modeProvider) == AppMode.direct
                      ? const _DirectNoRoutine()
                      : const Panel(child: Text('Aún no tienes rutina. Tu entrenador te la asignará pronto.'));
                }
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(routine.name, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.4)),
                    if ((routine.description ?? '').isNotEmpty) Muted(routine.description!),
                    if (ref.watch(planAuthorProvider).name case final by when by.isNotEmpty) Muted('Con $by', size: 12),
                    const SizedBox(height: 12),
                    if (saved != null && saved.finishedAt == null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Notice(
                          kind: NoticeKind.brand,
                          icon: Icons.play_circle_outline_rounded,
                          text: 'Tienes una sesión de ${saved.dayName} sin terminar.',
                        ),
                      )
                    else if (saved != null && saved.needsSync)
                      const Padding(
                        padding: EdgeInsets.only(bottom: 12),
                        child: Notice(icon: Icons.cloud_off_rounded, text: 'Una sesión terminada espera conexión para enviarse.'),
                      ),
                    const SectionTitle('Elige el día'),
                    // El de hoy con su cambio "solo por hoy", si lo tiene.
                    for (final day in [for (final d in routine.days) p.dayFor(d.id) ?? d])
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: _DayCard(
                          day: day,
                          next: day.id == (p.nextDay?.id),
                          inProgress: saved?.routineDayId == day.id && saved?.finishedAt == null,
                          // El cambio de hoy trae sus minutos (un circuito de 20 min no es la suma de sus filas).
                          minutes: day.id == p.overrideDay?.id ? p.override?.minutes : null,
                        ),
                      ),
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _DayCard extends ConsumerWidget {
  const _DayCard({required this.day, required this.next, required this.inProgress, this.minutes});
  final RoutineDay day;
  final int? minutes;
  final bool next;
  final bool inProgress;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    return Panel(
      key: Key('day-${day.id}'),
      padding: const EdgeInsets.fromLTRB(16, 14, 12, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(day.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
              if (next || inProgress)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(10)),
                  child: Text(
                    inProgress ? 'En curso' : 'Te toca',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: b.softForeground),
                  ),
                ),
            ],
          ),
          Muted('${day.exercises.length} ejercicios · ${minutes ?? day.estimatedMinutes} min', size: 12),
          const SizedBox(height: 8),
          for (final re in day.exercises)
            InkWell(
              onTap: () => showExerciseSheet(context, re),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(
                  children: [
                    Expanded(child: Text(re.exercise.name, style: const TextStyle(fontSize: 14))),
                    // Separado del nombre: con letra grande no se pegan («inclinado4 × 8–10»).
                    const SizedBox(width: 10),
                    Muted('${re.sets} × ${re.repsLabel}', size: 12),
                    const SizedBox(width: 4),
                    Icon(Icons.info_outline_rounded, size: 16, color: context.grays.mutedForeground),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 8),
          next || inProgress
              ? FilledButton(
                  onPressed: () => openSession(context, ref, day.id),
                  child: Text(inProgress ? 'Continuar' : 'Empezar'),
                )
              : OutlinedButton(
                  onPressed: () => openSession(context, ref, day.id),
                  child: const Text('Empezar este día'),
                ),
        ],
      ),
    );
  }
}

/// El directo sin rutina: no hay a quién esperar; la arma su entrenador IA.
class _DirectNoRoutine extends ConsumerStatefulWidget {
  const _DirectNoRoutine();

  @override
  ConsumerState<_DirectNoRoutine> createState() => _DirectNoRoutineState();
}

class _DirectNoRoutineState extends ConsumerState<_DirectNoRoutine> {
  var _asking = false;

  @override
  Widget build(BuildContext context) => Panel(
    key: const Key('direct-no-routine'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Aún no tienes rutina. Tu entrenador IA la arma con tu ficha.',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, height: 1.35),
        ),
        const SizedBox(height: 12),
        BrandButton(
          key: const Key('direct-make-routine'),
          label: 'Armar mi plan',
          icon: Icons.auto_awesome_rounded,
          busy: _asking,
          onTap: _asking
              ? null
              : () async {
                  setState(() => _asking = true);
                  final open = await requestCoachPlan(context, ref);
                  if (!mounted) return;
                  setState(() => _asking = false);
                  if (open && context.mounted) await context.push('/entrenador');
                },
        ),
      ],
    ),
  );
}
