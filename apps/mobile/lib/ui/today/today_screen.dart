import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/diet.dart';
import '../../models/json.dart';
import '../../models/org.dart';
import '../../models/tracking.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/flame.dart';
import '../fx/glow_ring.dart';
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
    final b = context.brand;
    final top = MediaQuery.paddingOf(context).top;
    return BrandBackdrop(
      scroll: _scroll,
      child: Stack(
        children: [
          Positioned.fill(child: _content(context, me, membership, plan, food, checkins, today)),
          // Velo bajo la barra de estado: el contenido se funde al pasar por debajo.
          Positioned(
            left: 0,
            right: 0,
            top: 0,
            height: top + 14,
            child: IgnorePointer(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [b.grays.canvas.withValues(alpha: 0.92), b.grays.canvas.withValues(alpha: 0)],
                  ),
                ),
              ),
            ),
          ),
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
    return RefreshIndicator(
      color: b.fill,
      onRefresh: () async {
        ref.invalidate(planProvider);
        ref.invalidate(foodDayProvider(dayKey(today)));
        ref.invalidate(checkinsProvider);
        await ref.read(planProvider.future).catchError((_) => const Plan());
      },
      child: ListView(
        controller: _scroll,
        padding: EdgeInsets.only(top: MediaQuery.paddingOf(context).top, bottom: 130),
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
                        child: _WorkoutHero(plan: p, scrollY: _scrollY),
                      ),
                      const SizedBox(height: 18),
                      Entrance(
                        index: 3,
                        child: _NutritionCard(food: food, diet: p.diet),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 18),
                Entrance(
                  index: 4,
                  child: _CheckinCard(checkins: checkins.value, today: today),
                ),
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
              Text('Hola, $name', style: const TextStyle(fontSize: 36, fontWeight: FontWeight.w800, letterSpacing: -1.2, height: 1.05)),
            ],
          ),
        ),
        if (streak != null) _StreakBadge(days: streak!),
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
          boxShadow: [
            if (days > 0) BoxShadow(color: const Color(0xffff7a00).withValues(alpha: 0.18), blurRadius: 18, offset: const Offset(0, 6)),
          ],
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            StreakFlame(days: days, size: 30),
            const SizedBox(width: 4),
            RollingNumber('$days', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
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
        boxShadow: isToday ? [BoxShadow(color: b.glow, blurRadius: 18, offset: const Offset(0, 8))] : null,
      ),
      child: Column(
        children: [
          Text(
            weekdayLetter(date),
            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: isToday ? fg.withValues(alpha: 0.85) : g.mutedForeground),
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

/// La tarjeta héroe: malla viva de la marca con parallax; vuela (Hero) hasta la sesión.
class _WorkoutHero extends ConsumerWidget {
  const _WorkoutHero({required this.plan, required this.scrollY});
  final Plan plan;
  final ValueNotifier<double> scrollY;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final day = plan.nextDay;
    if (plan.routine == null || day == null) return const _NoRoutine();
    final saved = ref.watch(savedWorkoutProvider).value;
    final inProgress = saved != null && saved.finishedAt == null && saved.routineDayId == day.id;
    final fg = b.fillForeground;
    final glass = fg.withValues(alpha: 0.16);
    final trainer = plan.routine!.createdByName;

    return DecoratedBox(
      key: const Key('workout-card'),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(32),
        boxShadow: [BoxShadow(color: b.glow, blurRadius: 40, offset: const Offset(0, 18), spreadRadius: -6)],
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
                      _GlassPill(
                        color: glass,
                        child: Text(inProgress ? 'EN CURSO' : 'HOY TOCA', style: _pill),
                      ),
                      const Spacer(),
                      _GlassPill(
                        color: glass,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.timer_outlined, size: 14, color: fg),
                            const SizedBox(width: 4),
                            Text('${day.estimatedMinutes} min', style: _pill),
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
                    ['${day.exercises.length} ejercicios', if (trainer.isNotEmpty) 'con $trainer'].join(' · '),
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: fg.withValues(alpha: 0.85)),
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
                            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: fg.withValues(alpha: 0.8)),
                          ),
                        ],
                      ),
                    ),
                  if (day.exercises.length > 3)
                    Padding(
                      padding: const EdgeInsets.only(left: 36),
                      child: Text(
                        '+${day.exercises.length - 3} más',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: fg.withValues(alpha: 0.75)),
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
                          boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.18), blurRadius: 18, offset: const Offset(0, 8))],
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

class _NoRoutine extends StatelessWidget {
  const _NoRoutine();

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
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
            child: Text('Aún no tienes rutina. Tu entrenador te la asignará pronto.', style: TextStyle(fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
  }
}

class _NutritionCard extends StatelessWidget {
  const _NutritionCard({required this.food, required this.diet});
  final AsyncValue<FoodDay> food;
  final Diet? diet;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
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
              if (left != null)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(color: left >= 0 ? b.soft : StatusColors.warningSoft, borderRadius: BorderRadius.circular(12)),
                  child: Text(
                    left >= 0 ? 'quedan ${number(left)} kcal' : 'pasaste ${number(-left)} kcal',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: left >= 0 ? b.softForeground : StatusColors.warning),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 16),
          if (targets == null && totals.kcal <= 0)
            // Sin dieta asignada y sin nada registrado: un anillo vacío con ceros no dice nada.
            Row(
              children: [
                _EmptyPlate(color: b.fill, track: g.track),
                const SizedBox(width: 18),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Aún sin dieta', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 4),
                      Muted('Tu nutricionista te la asignará. Mientras, toma foto a tus platos y lleva la cuenta.', size: 13),
                    ],
                  ),
                ),
              ],
            )
          else
            Row(
              children: [
                Semantics(
                  label: t > 0 ? '${totals.kcal.round()} de ${t.round()} kilocalorías' : '${totals.kcal.round()} kilocalorías',
                  excludeSemantics: true,
                  child: GlowRing(
                    value: t <= 0 ? 0 : totals.kcal / t,
                    colors: b.ringColors,
                    track: g.track,
                    size: 148,
                    stroke: 16,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        RollingNumber(
                          number(totals.kcal),
                          style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w800, letterSpacing: -1),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          t > 0 ? 'de ${number(t)} kcal' : 'kcal',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: g.mutedForeground),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 20),
                Expanded(
                  child: Column(
                    children: [
                      _MacroLine(label: 'Proteína', value: totals.proteinG, target: targets?.proteinG, color: b.fill, index: 0),
                      const SizedBox(height: 12),
                      _MacroLine(label: 'Carbos', value: totals.carbsG, target: targets?.carbsG, color: b.accentTone, index: 1),
                      const SizedBox(height: 12),
                      _MacroLine(label: 'Grasas', value: totals.fatG, target: targets?.fatG, color: b.deepTone, index: 2),
                    ],
                  ),
                ),
              ],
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
                  boxShadow: [BoxShadow(color: b.glow, blurRadius: 18, offset: const Offset(0, 8))],
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.photo_camera_rounded, color: b.fillForeground),
                    const SizedBox(width: 10),
                    Text(
                      'Foto del plato',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: b.fillForeground),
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

class _MacroLine extends StatelessWidget {
  const _MacroLine({required this.label, required this.value, required this.target, required this.color, required this.index});
  final String label;
  final double value;
  final double? target;
  final Color color;
  final int index;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final t = target ?? 0;
    final progress = t <= 0 ? 0.0 : (value / t).clamp(0.0, 1.0);
    return Semantics(
      label: t > 0 ? '$label ${value.round()} de ${t.round()} gramos' : '$label ${value.round()} gramos',
      excludeSemantics: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: g.mutedForeground),
                ),
              ),
              RollingNumber('${value.round()}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
              Text(
                t > 0 ? ' / ${t.round()} g' : ' g',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: g.mutedForeground),
              ),
            ],
          ),
          const SizedBox(height: 6),
          GrowBar(value: progress, color: color, track: g.track, delay: index * 90),
        ],
      ),
    );
  }
}

/// Plato vacío: anillo punteado que gira despacio con el ícono de cubiertos.
class _EmptyPlate extends StatefulWidget {
  const _EmptyPlate({required this.color, required this.track});
  final Color color;
  final Color track;

  @override
  State<_EmptyPlate> createState() => _EmptyPlateState();
}

class _EmptyPlateState extends State<_EmptyPlate> with SingleTickerProviderStateMixin {
  late final _spin = AnimationController(vsync: this, duration: const Duration(seconds: 18));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _spin.stop();
    } else if (!_spin.isAnimating) {
      _spin.repeat();
    }
  }

  @override
  void dispose() {
    _spin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: 104,
    child: Stack(
      alignment: Alignment.center,
      children: [
        RotationTransition(
          turns: _spin,
          child: CustomPaint(
            size: const Size.square(104),
            painter: _DashedRing(color: widget.color.withValues(alpha: 0.55), track: widget.track),
          ),
        ),
        Container(
          width: 62,
          height: 62,
          decoration: BoxDecoration(shape: BoxShape.circle, color: widget.color.withValues(alpha: 0.14)),
          child: Icon(Icons.restaurant_rounded, color: widget.color, size: 28),
        ),
      ],
    ),
  );
}

class _DashedRing extends CustomPainter {
  _DashedRing({required this.color, required this.track});
  final Color color;
  final Color track;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.shortestSide / 2 - 5;
    canvas.drawCircle(
      c,
      r,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 10
        ..color = track,
    );
    const n = 24;
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round
      ..color = color;
    for (var i = 0; i < n; i++) {
      final a = i / n * 2 * math.pi;
      canvas.drawArc(Rect.fromCircle(center: c, radius: r), a, 2 * math.pi / n * 0.35, false, p);
    }
  }

  @override
  bool shouldRepaint(_DashedRing old) => old.color != color || old.track != track;
}

/// Barra que crece con resorte.
class GrowBar extends StatelessWidget {
  const GrowBar({super.key, required this.value, required this.color, required this.track, this.height = 8, this.delay = 0});
  final double value;
  final Color color;
  final Color track;
  final double height;
  final int delay;

  @override
  Widget build(BuildContext context) {
    Widget bar(double v) => LayoutBuilder(
      builder: (context, box) => Stack(
        children: [
          Container(
            height: height,
            decoration: BoxDecoration(color: track, borderRadius: BorderRadius.circular(height)),
          ),
          Container(
            height: height,
            width: (box.maxWidth * v.clamp(0.0, 1.05)).clamp(v > 0 ? height : 0, box.maxWidth),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(height),
              gradient: LinearGradient(colors: [Color.lerp(color, Colors.white, 0.25)!, color]),
              boxShadow: [BoxShadow(color: color.withValues(alpha: 0.35), blurRadius: 8, offset: const Offset(0, 2))],
            ),
          ),
        ],
      ),
    );
    if (Motion.reduced(context)) return bar(value);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value),
      duration: Duration(milliseconds: 1300 + delay),
      curve: Motion.gentleCurve,
      builder: (context, v, _) => bar(v),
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
                boxShadow: [BoxShadow(color: b.glow, blurRadius: 14, offset: const Offset(0, 6))],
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
