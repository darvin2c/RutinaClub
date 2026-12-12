import 'dart:async';

import 'package:clock/clock.dart' as time;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../models/diet.dart';
import '../../models/json.dart';
import '../../models/org.dart';
import '../../models/tracking.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/mode.dart';
import '../../state/session.dart';
import '../catalog/review_screen.dart' show ReviewPromptCard;
import '../common.dart';
import '../direct/coach_screen.dart' show CoachAdjustedCard, requestCoachPlan;
import '../food/nutrition.dart';
import 'change_request.dart';
import '../fx/brand_fx.dart';
import '../hilo/hilo.dart' show inkOf;
import '../fx/flame.dart';
import '../fx/kit.dart';
import '../fx/mesh.dart';
import '../fx/motion.dart';
import '../fx/rolling_number.dart';
import '../fx/skeleton.dart';
import '../shell.dart';
import '../workout/workout_tab.dart';

/// Etiqueta del Hero que lleva la tarjeta del entrenamiento hasta la sesión.
String sessionHeroTag(String dayId) => 'session-hero-$dayId';

class TodayScreen extends ConsumerStatefulWidget {
  const TodayScreen({super.key, this.now});

  /// Para pruebas: la fecha de "hoy".
  final DateTime? now;

  @override
  ConsumerState<TodayScreen> createState() => _TodayScreenState();
}

class _TodayScreenState extends ConsumerState<TodayScreen> {
  final _scroll = ScrollController();
  final _scrollY = ValueNotifier<double>(0);

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() => _scrollY.value = _scroll.offset);
  }

  @override
  void dispose() {
    _scroll.dispose();
    _scrollY.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider);
    final membership = ref.watch(activeMembershipProvider);
    final plan = ref.watch(planProvider);
    final today = widget.now ?? DateTime.now();
    final food = ref.watch(foodDayProvider(dayKey(today)));
    final checkins = ref.watch(checkinsProvider);
    return BrandBackdrop(
      scroll: _scroll,
      child: Stack(
        children: [
          Positioned.fill(child: _content(context, me, membership, plan, food, checkins, today)),
          // Al hacer scroll, el contenido pasa bajo un vidrio y no bajo la hora del sistema.
          StatusBarVeil(scroll: _scroll),
        ],
      ),
    );
  }

  Widget _content(
    BuildContext context,
    Person? me,
    Membership? membership,
    AsyncValue<Plan> plan,
    AsyncValue<FoodDay> food,
    AsyncValue<List<Checkin>> checkins,
    DateTime today,
  ) {
    final b = context.brand;
    final firstTime = checkins.value?.isEmpty ?? false;
    return RefreshIndicator(
      color: b.fill,
      onRefresh: () async {
        ref.invalidate(planProvider);
        ref.invalidate(foodDayProvider(dayKey(today)));
        ref.invalidate(checkinsProvider);
        ref.invalidate(todayChangeProvider);
        await ref.read(planProvider.future).catchError((_) => const Plan());
      },
      child: ListView(
        key: const Key('today-list'),
        controller: _scroll,
        padding: EdgeInsets.only(top: MediaQuery.paddingOf(context).top, bottom: 160),
        children: [
          const TopBar(),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Entrance(
                  index: 0,
                  child: _Greeting(name: me?.firstName ?? '', today: today, streak: plan.value?.streakDays),
                ),
                if (membership?.inactive ?? false) ...[
                  const SizedBox(height: 12),
                  const Notice(text: 'Tu membresía está inactiva: puedes ver tu historial, pero no registrar.'),
                ],
                // Primera vez: un primer paso claro arriba, en vez de un Hoy que se siente vacío.
                if (firstTime && !(membership?.inactive ?? false)) ...[
                  const SizedBox(height: 20),
                  const Entrance(index: 1, child: _FirstStep()),
                ],
                const SizedBox(height: 20),
                AsyncBody<Plan>(
                  value: plan,
                  onRetry: () => ref.invalidate(planProvider),
                  loading: const _TodaySkeleton(),
                  builder: (p) => Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Entrance(
                        index: 1,
                        child: _WeekStrip(week: p.week, today: dayKey(today)),
                      ),
                      const SizedBox(height: 18),
                      Entrance(
                        index: 2,
                        child: _TodayTraining(plan: p, scrollY: _scrollY),
                      ),
                      // El directo: lo que su entrenador IA ajustó solo. El cliente: puntuar a
                      // su profesional cuando la API lo pide.
                      if (ref.watch(modeProvider) == AppMode.direct)
                        const CoachAdjustedCard()
                      else
                        const ReviewPromptCard(),
                      const SizedBox(height: 18),
                      Entrance(
                        index: 3,
                        child: _NutritionCard(food: food, diet: p.diet, direct: ref.watch(modeProvider) == AppMode.direct),
                      ),
                    ],
                  ),
                ),
                if (!firstTime) ...[
                  const SizedBox(height: 18),
                  Entrance(
                    index: 4,
                    child: _CheckinCard(checkins: checkins.value, today: today),
                  ),
                ],
                // El directo: el catálogo ya no es pestaña; queda a mano al final de Hoy.
                if (ref.watch(modeProvider) == AppMode.direct) ...[
                  const SizedBox(height: 18),
                  const Entrance(index: 5, child: _FindPro()),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Greeting extends StatelessWidget {
  const _Greeting({required this.name, required this.today, required this.streak});
  final String name;
  final DateTime today;
  final int? streak;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                longDay(today).toUpperCase(),
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: 1.4, color: g.mutedForeground),
              ),
              const SizedBox(height: 4),
              Text(
                'Hola, $name',
                style: const TextStyle(fontSize: 36, fontWeight: FontWeight.w800, letterSpacing: -1.2, height: 1.05),
              ),
            ],
          ),
        ),
        // Sin racha todavía no hay píldora: un "0 días" desanima, y el primer paso ya invita a empezar.
        if (streak != null && streak! > 0) _StreakBadge(days: streak!),
      ],
    );
  }
}

class _StreakBadge extends StatelessWidget {
  const _StreakBadge({required this.days});
  final int days;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final label = days == 1 ? '1 día' : '$days días';
    return Semantics(
      container: true,
      label: label,
      excludeSemantics: true,
      child: Container(
        key: const Key('streak'),
        padding: const EdgeInsets.fromLTRB(8, 6, 14, 6),
        decoration: BoxDecoration(
          color: g.card.withValues(alpha: b.dark ? 0.6 : 0.85),
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: (b.dark ? Colors.white : Colors.black).withValues(alpha: 0.06)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            StreakFlame(days: days, size: 30, memory: 'streak.flame'),
            const SizedBox(width: 4),
            RollingNumber('$days', memory: 'streak', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(width: 4),
            Text(
              days == 1 ? 'día' : 'días',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: g.mutedForeground),
            ),
          ],
        ),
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
    return Row(
      children: [
        for (var i = 0; i < week.length; i++)
          Expanded(
            child: Entrance(
              index: i,
              dy: 14,
              delay: const Duration(milliseconds: 120),
              child: _DayPill(day: week[i], isToday: week[i].date == today, index: i),
            ),
          ),
      ],
    );
  }
}

class _DayPill extends StatelessWidget {
  const _DayPill({required this.day, required this.isToday, required this.index});
  final WeekDay day;
  final bool isToday;
  final int index;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final date = DateTime.tryParse(day.date) ?? DateTime.now();
    final fg = isToday ? b.fillForeground : g.foreground;
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 3),
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(
        gradient: isToday ? b.heroGradient : null,
        color: isToday ? null : g.card.withValues(alpha: b.dark ? 0.35 : 0.55),
        borderRadius: BorderRadius.circular(18),
        boxShadow: isToday ? b.lift : null,
      ),
      child: Column(
        children: [
          Text(
            weekdayLetter(date),
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: isToday ? fg.withValues(alpha: 0.85) : g.mutedForeground,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            '${date.day}',
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: fg),
          ),
          const SizedBox(height: 6),
          Semantics(
            label: day.workedOut ? 'Entrenaste' : null,
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: day.workedOut ? 1 : 0),
              duration: Duration(milliseconds: 700 + index * 70),
              curve: Motion.bouncyCurve,
              builder: (context, s, _) => Transform.scale(
                scale: s,
                child: Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: isToday ? fg : b.fill,
                    boxShadow: [BoxShadow(color: (isToday ? fg : b.fill).withValues(alpha: 0.6), blurRadius: 6)],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// El entrenamiento de hoy con el pedido de cambio: mientras espera, solo la espera; decidido, lo
/// que decidió arriba y la tarjeta (con el cambio, si se aprobó).
class _TodayTraining extends ConsumerWidget {
  const _TodayTraining({required this.plan, required this.scrollY});
  final Plan plan;
  final ValueNotifier<double> scrollY;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final change = plan.routine == null ? null : ref.watch(todayChangeProvider).value;
    if (change != null && change.open) return ChangeRequestCard(request: change);
    final hero = _WorkoutHero(plan: plan, scrollY: scrollY, canAsk: change == null);
    if (change == null) return hero;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [ChangeRequestCard(request: change), const SizedBox(height: 14), hero],
    );
  }
}

/// La tarjeta héroe: malla viva de la marca con parallax; vuela (Hero) hasta la sesión.
class _WorkoutHero extends ConsumerWidget {
  const _WorkoutHero({required this.plan, required this.scrollY, this.canAsk = false});

  /// Sin pedido de hoy todavía: se ofrece "Pedir un cambio".
  final bool canAsk;
  final Plan plan;
  final ValueNotifier<double> scrollY;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final day = plan.nextDay;
    if (plan.routine == null || day == null) return const _NoRoutine();
    if (plan.restToday case final rest?) return _RestToday(label: rest.label ?? 'Descanso');
    // Una rutina nueva que empieza más adelante: se dice cuándo, no se ofrece entrenarla hoy.
    final starts = DateTime.tryParse(plan.routine!.startDate ?? '');
    final override = plan.override;
    // Por su cuenta el plan lo arma su entrenador IA, no la persona que figure como autora.
    final personal = ref.watch(sessionProvider).active?.org.kind == 'personal';
    final trainer = personal ? 'tu entrenador IA' : plan.routine!.createdByName;
    if (override == null && starts != null && DateUtils.dateOnly(starts).isAfter(DateUtils.dateOnly(time.clock.now()))) {
      return _StartsLater(name: plan.routine!.name, starts: starts, trainer: trainer.isEmpty ? null : trainer, ai: personal);
    }
    final saved = ref.watch(savedWorkoutProvider).value;
    final inProgress = saved != null && saved.finishedAt == null && saved.routineDayId == day.id;
    final fg = b.fillForeground;
    final glass = b.meshChip(0.16);

    return DecoratedBox(
      key: const Key('workout-card'),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(32),
        boxShadow: b.lift,
      ),
      child: Stack(
        children: [
          Positioned.fill(
            child: Hero(
              tag: sessionHeroTag(day.id),
              flightShuttleBuilder: meshFlight,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(32),
                child: BrandMesh(parallax: scrollY),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 20, 22, 22),
            child: DefaultTextStyle.merge(
              style: TextStyle(color: fg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: _GlassPill(
                            color: glass,
                            child: Text(
                              inProgress ? 'EN CURSO' : override != null ? 'HOY TOCA · SOLO HOY' : 'HOY TOCA',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: _pill,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      _GlassPill(
                        color: glass,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.timer_outlined, size: 14, color: fg),
                            const SizedBox(width: 4),
                            Text('${override?.minutes ?? day.estimatedMinutes} min', style: _pill),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 22),
                  AnimatedBuilder(
                    animation: scrollY,
                    builder: (context, child) => Transform.translate(offset: Offset(0, -scrollY.value * 0.06), child: child),
                    child: Text(
                      day.name,
                      style: const TextStyle(fontSize: 46, fontWeight: FontWeight.w800, letterSpacing: -1.6, height: 1.0),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    [
                      if (override?.label case final l?) ?_overrideTag(l, day.name),
                      '${day.exercises.length} ejercicios',
                      if (trainer.isNotEmpty && override == null) 'con $trainer',
                    ].join(' · '),
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: b.meshInk(0.85)),
                  ),
                  const SizedBox(height: 18),
                  for (var i = 0; i < day.exercises.length && i < 3; i++)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        children: [
                          Container(
                            width: 26,
                            height: 26,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(color: glass, shape: BoxShape.circle),
                            child: Text('${i + 1}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              day.exercises[i].exercise.name,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, height: 1.2),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Text(
                            '${day.exercises[i].sets}×${day.exercises[i].repsLabel}',
                            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: b.meshInk(0.8)),
                          ),
                        ],
                      ),
                    ),
                  if (day.exercises.length > 3)
                    Padding(
                      padding: const EdgeInsets.only(left: 36),
                      child: Text(
                        '+${day.exercises.length - 3} más',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: b.meshInk(0.75)),
                      ),
                    ),
                  if (day.paused.isNotEmpty)
                    Padding(
                      key: const Key('today-paused'),
                      padding: const EdgeInsets.only(top: 8),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(Icons.pause_circle_outline_rounded, size: 18, color: b.meshInk(0.8)),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              _pausedText(day.paused),
                              style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, height: 1.3, color: b.meshInk(0.85)),
                            ),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 18),
                  Semantics(
                    button: true,
                    child: Pressable(
                      key: const Key('start-workout'),
                      onTap: () => openSession(context, ref, day.id),
                      child: Container(
                        height: 62,
                        padding: const EdgeInsets.fromLTRB(8, 8, 20, 8),
                        decoration: BoxDecoration(
                          color: fg,
                          borderRadius: BorderRadius.circular(22),
                          boxShadow: [
                            BoxShadow(color: Colors.black.withValues(alpha: 0.14), blurRadius: 12, offset: const Offset(0, 2)),
                          ],
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 46,
                              height: 46,
                              decoration: BoxDecoration(gradient: b.heroGradient, shape: BoxShape.circle),
                              child: Icon(Icons.play_arrow_rounded, color: fg, size: 28),
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: FittedBox(
                                fit: BoxFit.scaleDown,
                                alignment: Alignment.centerLeft,
                                child: Text(
                                  inProgress ? 'Continuar entrenamiento' : 'Empezar entrenamiento',
                                  maxLines: 1,
                                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: b.fill),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Icon(Icons.arrow_forward_rounded, color: b.fill),
                          ],
                        ),
                      ),
                    ),
                  ),
                  if (canAsk && !inProgress && override == null) ...[
                    const SizedBox(height: 10),
                    Semantics(
                      button: true,
                      child: Pressable(
                        key: const Key('ask-change'),
                        // El directo se lo pide a su entrenador IA, que lo deja listo en Hoy.
                        onTap: () => ref.read(modeProvider) == AppMode.direct
                            ? context.push('/entrenador')
                            : showChangeRequest(
                                context,
                                professional: trainer.isEmpty ? 'tu entrenador' : trainer.split(' ').first,
                              ),
                        // Grafito sobre el color (con letra blanca); en un color claro, velo blanco con
                        // la letra del color. Un velo oscuro sobre el naranja lo volvía mostaza.
                        child: Container(
                          height: 50,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: b.darkInk ? Colors.white.withValues(alpha: 0.55) : inkOf(context).withValues(alpha: 0.88),
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.swap_horiz_rounded, color: fg, size: 20),
                              const SizedBox(width: 8),
                              Flexible(
                                child: FittedBox(fit: BoxFit.scaleDown, child: Text(
                                  'Pedir un cambio',
                                  maxLines: 1,
                                  style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: fg),
                                )),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  static const _pill = TextStyle(fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1.1);
}

/// Lo que el cambio de hoy agrega al nombre del día: "Con mancuernas", "en 30 min".
String? _overrideTag(String label, String dayName) {
  final rest = label.contains(dayName) ? label.replaceFirst(dayName, '') : label.split(' · ').first;
  final tag = rest.replaceAll(RegExp(r'^[\s·]+|[\s·]+$'), '');
  if (tag.isEmpty) return null;
  return tag[0].toUpperCase() + tag.substring(1);
}

/// En el vuelo del Hero solo viaja la malla (el texto de cada lado entra y sale aparte).
Widget meshFlight(BuildContext flight, Animation<double> a, HeroFlightDirection dir, BuildContext from, BuildContext to) {
  return AnimatedBuilder(
    animation: a,
    builder: (context, _) => ClipRRect(borderRadius: BorderRadius.circular(32 * (1 - a.value)), child: const BrandMesh()),
  );
}

class _GlassPill extends StatelessWidget {
  const _GlassPill({required this.color, required this.child});
  final Color color;
  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(12)),
    child: child,
  );
}

/// Para quien recién llega: registrar su punto de partida, con la marca y un botón claro.
class _FirstStep extends ConsumerWidget {
  const _FirstStep();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    return Pressable(
      key: const Key('first-step'),
      scale: 0.97,
      onTap: () => context.push('/progreso/checkin'),
      child: Container(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
        decoration: BoxDecoration(
          gradient: b.heroGradient,
          borderRadius: BorderRadius.circular(28),
          boxShadow: b.lift,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(
                    color: b.meshChip(0.18),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    'TU PRIMER PASO',
                    style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, letterSpacing: 1.2, color: b.fillForeground),
                  ),
                ),
                const Spacer(),
                Icon(Icons.flag_rounded, color: b.meshInk(0.85)),
              ],
            ),
            const SizedBox(height: 14),
            Text(
              'Registra tu punto de partida',
              style: TextStyle(
                fontSize: 24,
                height: 1.15,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.6,
                color: b.fillForeground,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              ref.watch(modeProvider) == AppMode.direct
                  ? 'Peso, medidas y una foto. Así verás cuánto avanzas desde hoy, y tu entrenador IA ajusta tu plan con eso.'
                  : 'Peso, medidas y una foto. Así verás cuánto avanzas desde hoy, y tu equipo también.',
              style: TextStyle(
                fontSize: 14.5,
                height: 1.4,
                fontWeight: FontWeight.w600,
                color: b.meshInk(0.85),
              ),
            ),
            const SizedBox(height: 16),
            Container(
              height: 50,
              padding: const EdgeInsets.symmetric(horizontal: 18),
              decoration: BoxDecoration(color: b.fillForeground, borderRadius: BorderRadius.circular(17)),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.insights_rounded, color: b.fill, size: 21),
                  const SizedBox(width: 9),
                  Flexible(
                    child: FittedBox(fit: BoxFit.scaleDown, child: Text(
                      'Hacer mi primer check-in',
                      maxLines: 1,
                      style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: b.fill),
                    )),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// La rutina nueva aún no empieza: cuándo, y quién la armó.
/// «En pausa por tu rodilla: Sentadilla goblet y Zancada reversa».
String _pausedText(List<RoutineExercise> paused) {
  final names = [for (final e in paused) e.exercise.name];
  final list = names.length == 1 ? names.first : '${names.take(names.length - 1).join(', ')} y ${names.last}';
  final joint = paused.map((e) => e.pausedJoint).nonNulls.toSet();
  final why = joint.length == 1 ? ' por tu ${joint.first}' : '';
  return 'En pausa$why: $list';
}

/// Hoy es descanso: el entrenador IA pasó la sesión a otro día.
class _RestToday extends ConsumerWidget {
  const _RestToday({required this.label});
  final String label;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final g = b.grays;
    final direct = ref.watch(modeProvider) == AppMode.direct;
    return Surface(
      key: const Key('today-rest'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 52,
                height: 52,
                decoration: BoxDecoration(gradient: b.heroGradient, borderRadius: BorderRadius.circular(18)),
                child: Icon(Icons.self_improvement_rounded, color: b.fillForeground),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('HOY DESCANSAS', style: TextStyle(fontSize: 12.5, letterSpacing: 1, fontWeight: FontWeight.w800, color: g.mutedForeground)),
                    const SizedBox(height: 4),
                    Text(label, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, height: 1.25, color: g.foreground)),
                  ],
                ),
              ),
            ],
          ),
          if (direct) ...[
            const SizedBox(height: 14),
            BrandButton(
              key: const Key('rest-train-anyway'),
              label: 'Prefiero entrenar hoy',
              secondary: true,
              compact: true,
              onTap: () => context.push(
                Uri(path: '/entrenador', queryParameters: {'pregunta': 'Mejor hago el plan completo hoy'}).toString(),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _StartsLater extends StatelessWidget {
  const _StartsLater({required this.name, required this.starts, this.trainer, this.ai = false});
  final String name;
  final DateTime starts;
  final String? trainer;
  final bool ai;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final day = DateFormat("EEEE d 'de' MMMM", 'es_PE').format(starts);
    return Surface(
      key: const Key('routine-starts-later'),
      child: Row(
        children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(gradient: b.heroGradient, borderRadius: BorderRadius.circular(18)),
            child: Icon(Icons.event_available_rounded, color: b.fillForeground),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('EMPIEZA EL ${day.toUpperCase()}', style: TextStyle(fontSize: 12.5, letterSpacing: 1, fontWeight: FontWeight.w800, color: g.mutedForeground)),
                const SizedBox(height: 4),
                Text(name, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: g.foreground)),
                if (trainer != null) ...[
                  const SizedBox(height: 2),
                  Text(ai ? 'Te la armó tu entrenador IA. Mírala en Entreno.' : 'Te la armó ${trainer!.split(' ').first}. Mírala en Entreno.', style: TextStyle(fontSize: 14, color: g.mutedForeground)),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _NoRoutine extends ConsumerStatefulWidget {
  const _NoRoutine();

  @override
  ConsumerState<_NoRoutine> createState() => _NoRoutineState();
}

class _NoRoutineState extends ConsumerState<_NoRoutine> {
  var _asking = false;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    // El directo no espera a nadie: su entrenador IA arma la rutina y la dieta.
    if (ref.watch(modeProvider) == AppMode.direct) {
      return Surface(
        key: const Key('direct-no-plan'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Tu entrenador IA arma tu rutina y tu dieta con tu ficha.',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, height: 1.3),
            ),
            const SizedBox(height: 12),
            BrandButton(
              key: const Key('direct-make-plan'),
              label: 'Armar mi plan',
              icon: Icons.auto_awesome_rounded,
              busy: _asking,
              onTap: _asking
                  ? null
                  : () async {
                      setState(() => _asking = true);
                      // Lo que la API no deja (filtro de salud, prueba vencida…) se explica aquí o en el chat.
                      final r = await requestCoachPlan(context, ref);
                      if (!mounted) return;
                      setState(() => _asking = false);
                      if (r.open && context.mounted) unawaited(context.push('/entrenador'));
                    },
            ),
          ],
        ),
      );
    }
    return Surface(
      child: Row(
        children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(gradient: b.heroGradient, borderRadius: BorderRadius.circular(18)),
            child: Icon(Icons.fitness_center_rounded, color: b.fillForeground),
          ),
          const SizedBox(width: 14),
          const Expanded(
            child: Text(
              'Aún no tienes rutina. Tu entrenador te la asignará pronto.',
              style: TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}

class _NutritionCard extends StatelessWidget {
  const _NutritionCard({required this.food, required this.diet, this.direct = false});
  final AsyncValue<FoodDay> food;
  final Diet? diet;

  /// Sin nutricionista: su dieta la arma su entrenador IA.
  final bool direct;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final day = food.value;
    final totals = day?.totals ?? const Macros();
    final targets = day?.targets ?? diet?.targets;
    final t = targets?.kcal ?? 0;
    final left = targets == null ? null : t - totals.kcal;
    return Surface(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  targets == null ? 'Comida de hoy' : 'Dieta de hoy',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3),
                ),
              ),
              if (left != null) KcalLeftChip(left: left),
            ],
          ),
          const SizedBox(height: 16),
          NutritionRow(
            totals: totals,
            targets: targets,
            memory: 'today',
            emptyText: direct ? 'Tu entrenador IA la arma con tu ficha. Mientras, toma foto a tus platos y lleva la cuenta.' : null,
          ),
          const SizedBox(height: 18),
          Semantics(
            button: true,
            child: Pressable(
              key: const Key('photo-button'),
              onTap: () => context.push('/comer/foto'),
              child: Container(
                height: 56,
                decoration: BoxDecoration(
                  gradient: b.heroGradient,
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: b.lift,
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.photo_camera_rounded, color: b.fillForeground),
                    const SizedBox(width: 10),
                    Flexible(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          'Foto del plato',
                          maxLines: 1,
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: b.fillForeground),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CheckinCard extends StatelessWidget {
  const _CheckinCard({required this.checkins, required this.today});
  final List<Checkin>? checkins;
  final DateTime today;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    var detail = 'Peso, medidas y fotos';
    var due = false;
    final list = checkins;
    if (list != null && list.isNotEmpty) {
      final last = DateTime.tryParse(list.first.date);
      if (last != null) {
        final days = DateTime(today.year, today.month, today.day).difference(last).inDays;
        due = days >= 7;
        detail = due ? 'Te toca: el último fue hace $days días' : 'El próximo en ${7 - days} ${7 - days == 1 ? 'día' : 'días'}';
      }
    } else if (list != null) {
      detail = 'Haz tu primer check-in';
      due = true;
    }
    return Pressable(
      key: const Key('checkin-reminder'),
      onTap: () => context.push('/progreso/checkin'),
      scale: 0.97,
      child: Surface(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Container(
              width: 50,
              height: 50,
              decoration: BoxDecoration(
                gradient: b.heroGradient,
                borderRadius: BorderRadius.circular(16),
                boxShadow: b.lift,
              ),
              child: Icon(Icons.insights_rounded, color: b.fillForeground),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Check-in semanal', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 2),
                  Muted(detail, size: 13),
                ],
              ),
            ),
            if (due)
              Container(
                margin: const EdgeInsets.only(right: 6),
                width: 10,
                height: 10,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: b.fill,
                  boxShadow: [BoxShadow(color: b.glow, blurRadius: 8)],
                ),
              ),
            Icon(Icons.chevron_right_rounded, color: context.grays.mutedForeground),
          ],
        ),
      ),
    );
  }
}

/// «Buscar un profesional»: para el directo que quiere a alguien de carne y hueso.
class _FindPro extends StatelessWidget {
  const _FindPro();

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Pressable(
      key: const Key('today-find-pro'),
      onTap: () => context.go('/profesionales'),
      scale: 0.97,
      child: Surface(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Container(
              width: 50,
              height: 50,
              decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(16)),
              child: Icon(Icons.search_rounded, color: g.foreground),
            ),
            const SizedBox(width: 14),
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Buscar un profesional', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                  SizedBox(height: 2),
                  Muted('Un entrenador o nutricionista que te acompañe', size: 13),
                ],
              ),
            ),
            Icon(Icons.chevron_right_rounded, color: g.mutedForeground),
          ],
        ),
      ),
    );
  }
}

class _TodaySkeleton extends StatelessWidget {
  const _TodaySkeleton();

  @override
  Widget build(BuildContext context) => Shimmer(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            for (var i = 0; i < 7; i++)
              const Expanded(
                child: Padding(padding: EdgeInsets.symmetric(horizontal: 3), child: Bone(height: 70, radius: 18)),
              ),
          ],
        ),
        const SizedBox(height: 18),
        const Bone(height: 330, radius: 32),
        const SizedBox(height: 18),
        const Bone(height: 260, radius: 28),
      ],
    ),
  );
}
