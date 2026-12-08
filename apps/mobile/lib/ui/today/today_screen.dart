import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../models/diet.dart';
import '../../models/json.dart';
import '../../models/tracking.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/session.dart';
import '../common.dart';
import '../workout/workout_tab.dart';
import '../shell.dart';

class TodayScreen extends ConsumerWidget {
  const TodayScreen({super.key, this.now});

  /// Para pruebas: la fecha de "hoy".
  final DateTime? now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider);
    final membership = ref.watch(activeMembershipProvider);
    final plan = ref.watch(planProvider);
    final today = now ?? DateTime.now();
    final food = ref.watch(foodDayProvider(dayKey(today)));
    final checkins = ref.watch(checkinsProvider);
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(planProvider);
        ref.invalidate(foodDayProvider(dayKey(today)));
        ref.invalidate(checkinsProvider);
        await ref.read(planProvider.future).catchError((_) => const Plan());
      },
      child: ListView(
        padding: const EdgeInsets.only(bottom: 24),
        children: [
          const TopBar(),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 10, 18, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Muted(longDay(today)),
                          Text(
                            'Hola, ${me?.firstName ?? ''}',
                            style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: -0.5),
                          ),
                        ],
                      ),
                    ),
                    if (plan.hasValue) _StreakChip(days: plan.requireValue.streakDays),
                  ],
                ),
                if (membership?.inactive ?? false) ...[
                  const SizedBox(height: 12),
                  const Notice(text: 'Tu membresía está inactiva: puedes ver tu historial, pero no registrar.'),
                ],
                const SizedBox(height: 14),
                AsyncBody<Plan>(
                  value: plan,
                  onRetry: () => ref.invalidate(planProvider),
                  builder: (p) => Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _WeekStrip(week: p.week, today: dayKey(today)),
                      const SizedBox(height: 14),
                      _WorkoutCard(plan: p),
                      const SizedBox(height: 14),
                      _DietCard(food: food, diet: p.diet),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                _CheckinReminder(checkins: checkins.value, today: today),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _StreakChip extends StatelessWidget {
  const _StreakChip({required this.days});
  final int days;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Container(
      key: const Key('streak'),
      height: 32,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(16)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.local_fire_department_rounded, size: 16, color: b.softForeground),
          const SizedBox(width: 4),
          Text(
            days == 1 ? '1 día' : '$days días',
            style: TextStyle(color: b.softForeground, fontWeight: FontWeight.w700, fontSize: 13),
          ),
        ],
      ),
    );
  }
}

class _WeekStrip extends StatelessWidget {
  const _WeekStrip({required this.week, required this.today});
  final List<WeekDay> week;
  final String today;

  @override
  Widget build(BuildContext context) {
    if (week.isEmpty) return const SizedBox.shrink();
    final b = context.brand;
    final g = context.grays;
    return Panel(
      radius: 18,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
      child: Row(
        children: [
          for (final d in week)
            Expanded(
              child: Builder(
                builder: (context) {
                  final date = DateTime.tryParse(d.date) ?? DateTime.now();
                  final isToday = d.date == today;
                  final fg = isToday ? b.fillForeground : g.foreground;
                  return Container(
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    decoration: BoxDecoration(
                      color: isToday ? b.fill : Colors.transparent,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Column(
                      children: [
                        Text(
                          weekdayLetter(date),
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: isToday ? fg.withValues(alpha: 0.85) : g.mutedForeground,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text('${date.day}', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: fg)),
                        const SizedBox(height: 4),
                        Semantics(
                          label: d.workedOut ? 'Entrenaste' : null,
                          child: Container(
                            width: 6,
                            height: 6,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: d.workedOut ? (isToday ? fg : b.fill) : Colors.transparent,
                            ),
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

class _WorkoutCard extends ConsumerWidget {
  const _WorkoutCard({required this.plan});
  final Plan plan;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final day = plan.nextDay;
    if (plan.routine == null || day == null) {
      return const Panel(
        child: Row(
          children: [
            Icon(Icons.fitness_center_rounded),
            SizedBox(width: 12),
            Expanded(child: Text('Aún no tienes rutina. Tu entrenador te la asignará pronto.')),
          ],
        ),
      );
    }
    final fg = b.fillForeground;
    final chipBg = fg.withValues(alpha: 0.18);
    final names = day.exercises.take(3).map((e) => e.exercise.name).toList();
    return Container(
      key: const Key('workout-card'),
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(color: b.fill, borderRadius: BorderRadius.circular(24)),
      child: DefaultTextStyle.merge(
        style: TextStyle(color: fg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'ENTRENAMIENTO DE HOY',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: 1, color: fg.withValues(alpha: 0.9)),
            ),
            const SizedBox(height: 12),
            Text(day.name, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: -0.5, height: 1.05)),
            const SizedBox(height: 4),
            Text(
              [
                '${day.exercises.length} ejercicios',
                '${day.estimatedMinutes} min',
                if (plan.routine!.createdByName.isNotEmpty) 'con ${plan.routine!.createdByName}',
              ].join(' · '),
              style: TextStyle(fontSize: 14, color: fg.withValues(alpha: 0.9)),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final n in names)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(color: chipBg, borderRadius: BorderRadius.circular(12)),
                    child: Text(n, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg)),
                  ),
              ],
            ),
            const SizedBox(height: 14),
            FilledButton.icon(
              key: const Key('start-workout'),
              style: FilledButton.styleFrom(backgroundColor: fg, foregroundColor: b.fill),
              onPressed: () => openSession(context, ref, day.id),
              icon: const Icon(Icons.play_arrow_rounded),
              label: const Text('Empezar entrenamiento'),
            ),
          ],
        ),
      ),
    );
  }
}

class _DietCard extends StatelessWidget {
  const _DietCard({required this.food, required this.diet});
  final AsyncValue<FoodDay> food;
  final Diet? diet;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final day = food.value;
    final totals = day?.totals ?? const Macros();
    final targets = day?.targets ?? diet?.targets;
    final left = targets == null ? null : targets.kcal - totals.kcal;
    return Panel(
      radius: 24,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              CalorieRing(value: totals.kcal, target: targets?.kcal),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Expanded(child: Text('Dieta de hoy', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700))),
                        if (left != null)
                          Muted(left >= 0 ? 'quedan ${number(left)} kcal' : 'pasaste ${number(-left)} kcal', size: 12),
                      ],
                    ),
                    const SizedBox(height: 8),
                    MacroBar(label: 'Proteína', value: totals.proteinG, target: targets?.proteinG, strong: true),
                    const SizedBox(height: 6),
                    MacroBar(label: 'Carbohidratos', value: totals.carbsG, target: targets?.carbsG),
                    const SizedBox(height: 6),
                    MacroBar(label: 'Grasas', value: totals.fatG, target: targets?.fatG),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          FilledButton.icon(
            key: const Key('photo-button'),
            style: FilledButton.styleFrom(backgroundColor: b.soft, foregroundColor: b.softForeground),
            onPressed: () => context.push('/comer/foto'),
            icon: const Icon(Icons.photo_camera_outlined),
            label: const Text('Foto del plato'),
          ),
        ],
      ),
    );
  }
}

class _CheckinReminder extends StatelessWidget {
  const _CheckinReminder({required this.checkins, required this.today});
  final List<Checkin>? checkins;
  final DateTime today;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    String detail = 'Peso, medidas y fotos';
    final list = checkins;
    if (list != null && list.isNotEmpty) {
      final last = DateTime.tryParse(list.first.date);
      if (last != null) {
        final days = DateTime(today.year, today.month, today.day).difference(last).inDays;
        detail = days >= 7 ? 'Te toca: el último fue hace $days días' : 'El próximo en ${7 - days} ${7 - days == 1 ? 'día' : 'días'}';
      }
    } else if (list != null) {
      detail = 'Haz tu primer check-in';
    }
    return Panel(
      key: const Key('checkin-reminder'),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      onTap: () => context.push('/progreso/checkin'),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(12)),
            child: Icon(Icons.trending_up_rounded, color: b.softForeground, size: 20),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Check-in semanal', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                Muted(detail, size: 12),
              ],
            ),
          ),
          Icon(Icons.chevron_right_rounded, color: context.grays.mutedForeground),
        ],
      ),
    );
  }
}
