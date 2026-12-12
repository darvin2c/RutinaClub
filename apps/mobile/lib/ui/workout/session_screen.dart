import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' show ImageFilter, FontFeature;

import 'package:flutter/physics.dart';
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
import '../fx/brand_fx.dart';
import '../fx/confetti.dart';
import '../fx/glass_sheet.dart';
import '../fx/glow_ring.dart';
import '../fx/mesh.dart';
import '../fx/motion.dart';
import '../fx/rolling_number.dart';
import '../fx/skeleton.dart';
import '../today/today_screen.dart' show meshFlight, sessionHeroTag;
import 'exercise_sheet.dart';
import 'session_controller.dart';
import 'workout_tab.dart' show savedWorkoutProvider;

/// Fondo de las capas inmersivas (descanso, resumen): casi negro, para que la marca brille.
const _night = Color(0xff0b0b10);

class SessionScreen extends ConsumerStatefulWidget {
  const SessionScreen({super.key, required this.dayId});
  final String dayId;

  @override
  ConsumerState<SessionScreen> createState() => _SessionScreenState();
}

class _SessionScreenState extends ConsumerState<SessionScreen> {
  SessionController? _c;
  final _confetti = ConfettiController();
  final _recordSeen = <String>{};
  String? _recordBanner;
  Timer? _bannerTimer;

  @override
  void dispose() {
    _c?.removeListener(_watchRecords);
    _c?.dispose();
    _confetti.dispose();
    _bannerTimer?.cancel();
    super.dispose();
  }

  SessionController _controllerFor(RoutineDay day, String orgId) {
    final existing = _c;
    if (existing != null && existing.day.id == day.id && existing.orgId == orgId) return existing;
    existing?.removeListener(_watchRecords);
    existing?.dispose();
    final c = SessionController(store: ref.read(servicesProvider).workouts, orgId: orgId, day: day);
    _c = c;
    _recordSeen.clear();
    c.addListener(_watchRecords);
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

  /// Cuando una serie recién hecha supera el récord: confeti, aviso y vibración fuerte.
  void _watchRecords() {
    final c = _c;
    if (c == null || c.workout == null) return;
    String? fresh;
    for (final re in c.day.exercises) {
      for (final s in c.setsOf(re)) {
        final key = '${re.id}:${s.setNumber}';
        if (c.isRecord(s, re)) {
          if (_recordSeen.add(key)) fresh = '${decimal(s.weightKg)} kg en ${re.exercise.name}';
        } else {
          _recordSeen.remove(key);
        }
      }
    }
    if (fresh == null || !mounted) return;
    HapticFeedback.heavyImpact();
    Future<void>.delayed(const Duration(milliseconds: 140), HapticFeedback.heavyImpact);
    _confetti.burst(origin: const Offset(0.5, 0.18), count: 110);
    _bannerTimer?.cancel();
    setState(() => _recordBanner = fresh);
    _bannerTimer = Timer(const Duration(milliseconds: 2800), () {
      if (mounted) setState(() => _recordBanner = null);
    });
  }

  @override
  Widget build(BuildContext context) {
    final plan = ref.watch(planProvider);
    final orgId = ref.watch(activeOrgIdProvider);
    final b = context.brand;
    return Scaffold(
      backgroundColor: b.grays.canvas,
      body: AsyncBody<Plan>(
        value: plan,
        onRetry: () => ref.invalidate(planProvider),
        builder: (p) {
          final day = p.dayFor(widget.dayId);
          if (day == null || orgId == null) {
            return SafeArea(
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('No encontramos ese día de la rutina.'),
                    TextButton(onPressed: () => context.go('/entreno'), child: const Text('Volver')),
                  ],
                ),
              ),
            );
          }
          final c = _controllerFor(day, orgId);
          return ListenableBuilder(
            listenable: c,
            builder: (context, _) => Stack(
              children: [
                // El confeti cae sobre la sesión y el descanso, pero detrás del aviso de récord:
                // el texto del aviso se lee completo.
                Positioned.fill(
                  child: Confetti(
                    controller: _confetti,
                    colors: b.ringColors,
                    child: Stack(
                      children: [
                        Positioned.fill(
                          child: _SessionBody(c: c, trainerName: ref.watch(planAuthorProvider).name),
                        ),
                        Positioned.fill(
                          child: AnimatedSwitcher(
                            duration: const Duration(milliseconds: 380),
                            reverseDuration: const Duration(milliseconds: 220),
                            switchInCurve: Curves.easeOutCubic,
                            transitionBuilder: (child, a) => FadeTransition(
                              opacity: a,
                              child: ScaleTransition(scale: Tween(begin: 1.06, end: 1.0).animate(a), child: child),
                            ),
                            child: c.restEndsAt != null ? _RestOverlay(key: const Key('rest-bar'), c: c) : const SizedBox.shrink(),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                _RecordBanner(text: _recordBanner),
              ],
            ),
          );
        },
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
    if (c.loading) {
      return Column(
        children: [
          _Header(c: c),
          // Esqueleto con la forma real: título, chips y las tarjetas de las series.
          Expanded(
            child: Shimmer(
              child: ListView(
                key: const Key('session-skeleton'),
                physics: const NeverScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(16, 22, 16, 0),
                children: [
                  const FractionallySizedBox(alignment: Alignment.centerLeft, widthFactor: 0.7, child: Bone(height: 34, radius: 10)),
                  const SizedBox(height: 14),
                  const Row(
                    children: [Bone(width: 120, height: 30, radius: 12), SizedBox(width: 8), Bone(width: 130, height: 30, radius: 12)],
                  ),
                  const SizedBox(height: 22),
                  for (var i = 0; i < 3; i++) const Padding(padding: EdgeInsets.only(bottom: 12), child: Bone(height: 104, radius: 26)),
                ],
              ),
            ),
          ),
        ],
      );
    }
    if (c.workout == null) {
      return SafeArea(
        child: ErrorBox(error: Exception(c.error ?? ''), onRetry: c.open),
      );
    }
    final re = c.current;
    final b = context.brand;
    return Column(
      children: [
        _Header(c: c),
        Expanded(
          // Lo que baja hasta el borde se desvanece: la barra de gestos del sistema no queda
          // dibujada sobre un nombre o una serie.
          child: BottomFade(
            child: ListView(
              key: const Key('session-list'),
              padding: EdgeInsets.fromLTRB(18, 18, 18, 32 + MediaQuery.viewPaddingOf(context).bottom),
              children: [
                AnimatedSize(
                  duration: const Duration(milliseconds: 300),
                  curve: Curves.easeOutCubic,
                  child: c.offline
                      ? const Padding(
                          padding: EdgeInsets.only(bottom: 12),
                          child: Notice(
                            key: Key('offline-notice'),
                            icon: Icons.cloud_off_rounded,
                            text: 'Sin conexión: tus series se guardan en el teléfono y se envían solas.',
                          ),
                        )
                      : const SizedBox(width: double.infinity),
                ),
                AnimatedSwitcher(
                  duration: Motion.reduced(context) ? Duration.zero : const Duration(milliseconds: 520),
                  switchInCurve: Motion.bouncyCurve,
                  switchOutCurve: Curves.easeIn,
                  layoutBuilder: (current, previous) => Stack(
                    alignment: Alignment.topCenter,
                    children: [
                      ...previous.map((w) => Positioned(left: 0, right: 0, top: 0, child: w)),
                      ?current,
                    ],
                  ),
                  transitionBuilder: (child, a) => FadeTransition(
                    opacity: a,
                    child: SlideTransition(
                      position: Tween(begin: const Offset(0.12, 0), end: Offset.zero).animate(a),
                      child: child,
                    ),
                  ),
                  child: _ExerciseBlock(key: ValueKey(re.id), c: c, re: re, trainerName: trainerName),
                ),
                const SizedBox(height: 26),
                _ExerciseTimeline(c: c),
                const SizedBox(height: 22),
                Semantics(
                  button: true,
                  child: Pressable(
                    key: const Key('finish-workout'),
                    onTap: () => _finish(context),
                    child: Container(
                      height: 60,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        gradient: b.heroGradient,
                        borderRadius: BorderRadius.circular(20),
                        boxShadow: b.lift,
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.flag_rounded, color: b.fillForeground),
                          const SizedBox(width: 10),
                          Flexible(
                            child: FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Text(
                                'Terminar sesión',
                                style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: b.fillForeground),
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
          ),
        ),
      ],
    );
  }

  Future<void> _finish(BuildContext context) async {
    final missing = c.workout!.sets.where((s) => !s.done).length;
    if (missing > 0) {
      final ok = await showConfirmSheet(
        context,
        title: '¿Terminar la sesión?',
        message: missing == 1 ? 'Te falta 1 serie.' : 'Te faltan $missing series.',
        confirm: 'Terminar',
        cancel: 'Seguir',
      );
      if (!ok) return;
    }
    final summary = await c.finish();
    if (!context.mounted) return;
    HapticFeedback.heavyImpact();
    await showGeneralDialog<void>(
      context: context,
      barrierDismissible: false,
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 520),
      pageBuilder: (context, _, _) => SummaryView(summary: summary, dayName: c.day.name),
      transitionBuilder: (context, a, _, child) => FadeTransition(
        opacity: CurvedAnimation(parent: a, curve: Curves.easeOut),
        child: ScaleTransition(
          scale: Tween(begin: 1.08, end: 1.0).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)),
          child: child,
        ),
      ),
    );
    if (!context.mounted) return;
    // `go` reemplaza la pila: el `await push` de quien abrió la sesión no vuelve, así que el
    // plan (día siguiente, racha, semana) se refresca aquí.
    ProviderScope.containerOf(context, listen: false)
      ..invalidate(planProvider)
      ..invalidate(savedWorkoutProvider);
    context.go('/hoy');
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.c});
  final SessionController c;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        Positioned.fill(
          child: Hero(
            tag: sessionHeroTag(c.day.id),
            flightShuttleBuilder: _sessionFlight,
            child: const ClipRRect(
              borderRadius: BorderRadius.vertical(bottom: Radius.circular(32)),
              child: BrandMesh(),
            ),
          ),
        ),
        _HeaderContent(c: c),
      ],
    );
  }
}

/// Vuelo de la malla desde la tarjeta de Hoy: el título de la sesión aparece sobre la malla
/// mientras aterriza (el vuelo tapa la cabecera real hasta el final; sin esto quedaba un
/// instante con la malla sola y luego el título de golpe).
Widget _sessionFlight(BuildContext flight, Animation<double> a, HeroFlightDirection dir, BuildContext from, BuildContext to) {
  final mesh = meshFlight(flight, a, dir, from, to);
  final header = (dir == HeroFlightDirection.push ? to : from).findAncestorWidgetOfExactType<_Header>();
  if (header == null) return mesh;
  final width = MediaQuery.sizeOf(flight).width;
  return Stack(
    fit: StackFit.expand,
    children: [
      mesh,
      ClipRect(
        child: OverflowBox(
          alignment: Alignment.topLeft,
          minWidth: width,
          maxWidth: width,
          minHeight: 0,
          maxHeight: double.infinity,
          child: FadeTransition(
            opacity: CurvedAnimation(
              parent: a,
              curve: const Interval(0.55, 1, curve: Curves.easeOut),
            ),
            child: Material(
              type: MaterialType.transparency,
              child: _HeaderContent(c: header.c),
            ),
          ),
        ),
      ),
    ],
  );
}

class _HeaderContent extends StatelessWidget {
  const _HeaderContent({required this.c});
  final SessionController c;

  @override
  Widget build(BuildContext context) {
    final fg = context.brand.fillForeground;
    final total = c.day.exercises.length;
    final top = MediaQuery.paddingOf(context).top;
    final pct = (c.progress * 100).round();
    return Padding(
      padding: EdgeInsets.fromLTRB(10, top + 6, 18, 20),
      child: DefaultTextStyle.merge(
        style: TextStyle(color: fg),
        child: Column(
          children: [
            Row(
              children: [
                Material(
                  color: fg.withValues(alpha: 0.16),
                  shape: const CircleBorder(),
                  child: IconButton(
                    tooltip: 'Volver',
                    color: fg,
                    onPressed: () => context.canPop() ? context.pop() : context.go('/entreno'),
                    icon: const Icon(Icons.arrow_back_rounded),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        c.day.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.8, height: 1.1),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Ejercicio ${c.exerciseIndex + 1} de $total',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: fg.withValues(alpha: 0.82)),
                      ),
                    ],
                  ),
                ),
                Semantics(
                  label: '$pct %',
                  excludeSemantics: true,
                  child: GlowRing(
                    value: c.progress,
                    colors: [fg.withValues(alpha: 0.7), fg],
                    track: fg.withValues(alpha: 0.2),
                    size: 62,
                    stroke: 7,
                    glow: false,
                    duration: const Duration(milliseconds: 900),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        RollingNumber(
                          '$pct',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: fg),
                          fromZero: false,
                        ),
                        Padding(
                          padding: const EdgeInsets.only(bottom: 1),
                          child: Text(
                            '%',
                            style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: fg),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                for (var i = 0; i < total; i++)
                  Expanded(
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 600),
                      curve: Motion.bouncyCurve,
                      height: i == c.exerciseIndex ? 8 : 6,
                      margin: const EdgeInsets.symmetric(horizontal: 3),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(4),
                        color: c.exerciseDone(c.day.exercises[i])
                            ? fg
                            : i == c.exerciseIndex
                            ? fg.withValues(alpha: 0.55)
                            : fg.withValues(alpha: 0.2),
                        boxShadow: c.exerciseDone(c.day.exercises[i]) ? [BoxShadow(color: fg.withValues(alpha: 0.5), blurRadius: 8)] : null,
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _ExerciseBlock extends StatelessWidget {
  const _ExerciseBlock({super.key, required this.c, required this.re, required this.trainerName});
  final SessionController c;
  final RoutineExercise re;
  final String trainerName;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final sets = c.setsOf(re);
    final record = c.records[re.exercise.id];
    // Si en esta sesión ya se superó, la etiqueta muestra el récord nuevo.
    final sessionBest = sets
        .where((s) => s.done && (s.reps ?? 0) >= 1 && s.weightKg != null)
        .fold<double?>(null, (m, s) => m == null || s.weightKg! > m ? s.weightKg : m);
    final beaten = record != null && sessionBest != null && sessionBest > record;
    // La pista del gesto se muestra hasta la primera serie de la sesión, no en cada ejercicio.
    final anyDone = c.workout?.sets.any((s) => s.done) ?? sets.any((s) => s.done);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // El récord va arriba del nombre, en su propia línea y siempre con el mismo alto: mientras
        // llega es un hueso que brilla, y si aún no hay récord lo dice. Al llegar o al batirlo no se
        // mueve nada de la pantalla.
        Align(
          alignment: Alignment.centerLeft,
          child: AnimatedSwitcher(
            duration: const Duration(milliseconds: 360),
            switchInCurve: Curves.easeOutCubic,
            layoutBuilder: (current, previous) => Stack(alignment: Alignment.centerLeft, children: [...previous, ?current]),
            child: !c.records.containsKey(re.exercise.id)
                ? const Shimmer(key: ValueKey('record-loading'), child: Bone(width: 130, height: 28, radius: 12))
                : record == null
                ? Container(
                    key: const Key('record-none'),
                    height: 28,
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(12)),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.emoji_events_outlined, size: 14, color: g.mutedForeground),
                        const SizedBox(width: 4),
                        Text(
                          'Aún sin récord',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: g.mutedForeground),
                        ),
                      ],
                    ),
                  )
                : Container(
                    key: const Key('record-chip'),
                    height: 28,
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(colors: [Color(0xffffe082), Color(0xffffb300)]),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.emoji_events_rounded, size: 14, color: Color(0xff5d3a00)),
                        const SizedBox(width: 4),
                        // Con la letra grande la etiqueta se achica antes de salirse.
                        Flexible(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: AnimatedSwitcher(
                              duration: const Duration(milliseconds: 520),
                              switchInCurve: Motion.bouncyCurve,
                              transitionBuilder: (child, a) => ScaleTransition(
                                scale: a,
                                child: FadeTransition(opacity: a, child: child),
                              ),
                              child: Text(
                                beaten ? 'Nuevo récord ${decimal(sessionBest)} kg' : 'Récord ${decimal(record)} kg',
                                key: ValueKey(beaten),
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Color(0xff5d3a00)),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
          ),
        ),
        const SizedBox(height: 10),
        Text(re.exercise.name, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, letterSpacing: -0.9, height: 1.1)),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            _Chip(icon: Icons.repeat_rounded, text: '${re.sets} × ${re.repsLabel}${re.timed ? '' : ' reps'}'),
            _Chip(icon: Icons.hourglass_bottom_rounded, text: 'descanso ${restLabel(re.restSeconds)}'),
            Pressable(
              key: const Key('exercise-info'),
              onTap: () => showExerciseSheet(context, re),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(12)),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.menu_book_rounded, size: 15, color: b.softForeground),
                    const SizedBox(width: 4),
                    Text(
                      'Cómo se hace',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: b.softForeground),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        AnimatedSize(
          duration: const Duration(milliseconds: 300),
          child: anyDone
              ? const SizedBox(width: double.infinity)
              : Padding(
                  padding: const EdgeInsets.only(bottom: 10, left: 4),
                  child: Row(
                    children: [
                      Icon(Icons.touch_app_rounded, size: 16, color: g.mutedForeground),
                      const SizedBox(width: 6),
                      Expanded(child: Muted('Mantén el ✓ o desliza la serie a la derecha para completarla.', size: 12)),
                    ],
                  ),
                ),
        ),
        for (final s in sets)
          Padding(
            padding: EdgeInsets.only(bottom: s.done ? 8 : 10),
            child: _SetCard(
              key: ValueKey('${re.id}:${s.setNumber}'),
              c: c,
              re: re,
              s: s,
              current: !s.done && s.setNumber == sets.firstWhere((x) => !x.done, orElse: () => s).setNumber,
            ),
          ),
        if ((re.notes ?? '').isNotEmpty) ...[const SizedBox(height: 4), _TrainerNote(name: trainerName, note: re.notes!)],
      ],
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(12)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: g.mutedForeground),
          const SizedBox(width: 4),
          Text(
            text,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
          ),
        ],
      ),
    );
  }
}

/// Una serie: se completa manteniendo el ✓ o deslizándola a la derecha.
class _SetCard extends StatefulWidget {
  const _SetCard({super.key, required this.c, required this.re, required this.s, required this.current});

  /// La próxima serie por hacer de este ejercicio: va destacada; las demás pendientes, atenuadas.
  final bool current;
  final SessionController c;
  final RoutineExercise re;
  final WorkoutSet s;

  @override
  State<_SetCard> createState() => _SetCardState();
}

class _SetCardState extends State<_SetCard> with SingleTickerProviderStateMixin {
  late final AnimationController _drag = AnimationController.unbounded(vsync: this);
  double _width = 1;

  @override
  void dispose() {
    _drag.dispose();
    super.dispose();
  }

  void _complete() {
    // El campo que se estaba editando suelta el foco (cierra el teclado y su borde).
    FocusManager.instance.primaryFocus?.unfocus();
    HapticFeedback.mediumImpact();
    widget.c.toggleDone(widget.re.id, widget.s.setNumber);
  }

  void _onDragUpdate(DragUpdateDetails d) {
    if (widget.s.done) return;
    final next = (_drag.value + d.delta.dx).clamp(0.0, _width * 0.8);
    final crossed = _drag.value < _width * 0.35 && next >= _width * 0.35;
    if (crossed) HapticFeedback.selectionClick();
    _drag.value = next;
  }

  void _onDragEnd(DragEndDetails d) {
    if (widget.s.done) return;
    final fire = _drag.value >= _width * 0.35 || d.primaryVelocity! > 900;
    _drag.animateWith(SpringSimulation(Motion.snappy, _drag.value, 0, d.primaryVelocity! / 4));
    if (fire) _complete();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final s = widget.s;
    final re = widget.re;
    final prev = s.previous;
    final record = widget.c.isRecord(s, re);
    return LayoutBuilder(
      builder: (context, box) {
        _width = box.maxWidth;
        return GestureDetector(
          onHorizontalDragUpdate: _onDragUpdate,
          onHorizontalDragEnd: _onDragEnd,
          child: Stack(
            children: [
              // Lo que se ve al deslizar: la marca con el check.
              Positioned.fill(
                child: AnimatedBuilder(
                  animation: _drag,
                  builder: (context, _) {
                    final p = (_drag.value / (_width * 0.35)).clamp(0.0, 1.0);
                    return Opacity(
                      opacity: p,
                      child: Container(
                        alignment: Alignment.centerLeft,
                        padding: const EdgeInsets.only(left: 22),
                        decoration: BoxDecoration(gradient: b.heroGradient, borderRadius: BorderRadius.circular(22)),
                        child: Transform.scale(
                          scale: 0.6 + 0.6 * p,
                          child: Icon(Icons.check_rounded, color: b.fillForeground, size: 30),
                        ),
                      ),
                    );
                  },
                ),
              ),
              AnimatedBuilder(
                animation: _drag,
                builder: (context, child) => Transform.translate(offset: Offset(_drag.value, 0), child: child),
                child: AnimatedOpacity(
                  duration: const Duration(milliseconds: 320),
                  opacity: s.done || widget.current ? 1 : 0.55,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 420),
                    curve: Curves.easeOutCubic,
                    padding: s.done
                        ? const EdgeInsets.fromLTRB(10, 6, 8, 6)
                        : widget.current
                        ? const EdgeInsets.fromLTRB(12, 16, 10, 16)
                        : const EdgeInsets.fromLTRB(12, 10, 10, 10),
                    decoration: BoxDecoration(
                      color: s.done ? null : g.card,
                      gradient: s.done
                          ? LinearGradient(
                              colors: [b.soft, Color.lerp(b.soft, g.card, 0.5)!],
                              begin: Alignment.centerLeft,
                              end: Alignment.centerRight,
                            )
                          : null,
                      borderRadius: BorderRadius.circular(s.done ? 18 : 22),
                      border: Border.all(
                        width: widget.current ? 2 : 1,
                        color: widget.current
                            ? b.fill
                            : s.done
                            ? b.fill.withValues(alpha: 0.25)
                            : (b.dark ? Colors.white.withValues(alpha: 0.06) : g.border),
                      ),
                      boxShadow: widget.current
                          ? b.lift
                          : s.done
                          ? null
                          : b.softShadow,
                    ),
                    child: AnimatedSize(
                      duration: const Duration(milliseconds: 380),
                      curve: Curves.easeOutCubic,
                      alignment: Alignment.topCenter,
                      child: Row(
                        children: [
                          AnimatedContainer(
                            duration: const Duration(milliseconds: 420),
                            width: s.done ? 28 : 34,
                            height: s.done ? 28 : 34,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              gradient: s.done || widget.current ? b.heroGradient : null,
                              color: s.done || widget.current ? null : g.secondary,
                            ),
                            child: Text(
                              '${s.setNumber}',
                              style: TextStyle(
                                fontSize: s.done ? 12 : 14,
                                fontWeight: FontWeight.w800,
                                color: s.done || widget.current ? b.fillForeground : g.foreground,
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          if (s.done)
                            // Hecha: una línea compacta con lo que se hizo.
                            Expanded(
                              child: Row(
                                children: [
                                  Flexible(
                                    child: FittedBox(fit: BoxFit.scaleDown, child: Text(
                                      maxLines: 1,
                                      '${s.weightKg == null ? '–' : decimal(s.weightKg)} kg × ${s.reps ?? '–'}',
                                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: b.softForeground),
                                    )),
                                  ),
                                  if (record) ...[
                                    const SizedBox(width: 8),
                                    const Icon(Icons.emoji_events_rounded, size: 16, color: Color(0xffffa000)),
                                    const SizedBox(width: 2),
                                    Text(
                                      'Récord',
                                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: b.primary),
                                    ),
                                  ],
                                ],
                              ),
                            )
                          else ...[
                            SizedBox(
                              width: 58,
                              child: record
                                  ? Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        const Icon(Icons.emoji_events_rounded, size: 18, color: Color(0xffffa000)),
                                        Text(
                                          'Récord',
                                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: b.primary),
                                        ),
                                      ],
                                    )
                                  : Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: prev == null || prev.weightKg == null
                                          ? [
                                              Text(
                                                'Primera vez',
                                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
                                              ),
                                            ]
                                          : [
                                              Text(
                                                'Anterior',
                                                style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: g.mutedForeground),
                                              ),
                                              const SizedBox(height: 2),
                                              Text(
                                                '${decimal(prev.weightKg)} × ${prev.reps ?? '–'}',
                                                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                                              ),
                                            ],
                                    ),
                            ),
                            Expanded(
                              child: _NumberField(
                                key: Key('kg-${re.id}-${s.setNumber}'),
                                value: s.weightKg,
                                decimals: true,
                                unit: 'kg',
                                big: widget.current,
                                label: 'Peso de la serie ${s.setNumber}',
                                onChanged: (v) => widget.c.updateSet(re.id, s.setNumber, weightKg: v),
                              ),
                            ),
                            Expanded(
                              child: _NumberField(
                                key: Key('reps-${re.id}-${s.setNumber}'),
                                value: s.reps?.toDouble(),
                                unit: re.timed ? 's' : 'reps',
                                big: widget.current,
                                label: re.timed ? 'Segundos de la serie ${s.setNumber}' : 'Repeticiones de la serie ${s.setNumber}',
                                onChanged: (v) => widget.c.updateSet(re.id, s.setNumber, reps: v?.round()),
                              ),
                            ),
                          ],
                          const SizedBox(width: 6),
                          _HoldCheck(
                            key: Key('done-${re.id}-${s.setNumber}'),
                            done: s.done,
                            label: s.done ? 'Serie ${s.setNumber} hecha' : 'Marcar serie ${s.setNumber} como hecha',
                            onComplete: _complete,
                            onUndo: () {
                              HapticFeedback.selectionClick();
                              widget.c.toggleDone(re.id, s.setNumber);
                            },
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// Botón ✓: se mantiene presionado hasta llenar el anillo; al completarse el check se dibuja y rebota.
/// Ya hecha, un toque la desmarca. Los lectores de pantalla la marcan con la acción normal.
class _HoldCheck extends StatefulWidget {
  const _HoldCheck({super.key, required this.done, required this.label, required this.onComplete, required this.onUndo});
  final bool done;
  final String label;
  final VoidCallback onComplete;
  final VoidCallback onUndo;

  @override
  State<_HoldCheck> createState() => _HoldCheckState();
}

class _HoldCheckState extends State<_HoldCheck> with TickerProviderStateMixin {
  late final AnimationController _hold = AnimationController(vsync: this, duration: const Duration(milliseconds: 420));
  late final AnimationController _pop = AnimationController.unbounded(vsync: this, value: 1);
  Offset? _down;

  /// El toque empezó sobre una serie ya hecha: al soltar se desmarca.
  bool _undoOnUp = false;

  @override
  void initState() {
    super.initState();
    _hold.addStatusListener((s) {
      if (s == AnimationStatus.completed) {
        _hold.value = 0;
        _down = null;
        _bounce();
        widget.onComplete();
      }
    });
  }

  void _bounce() {
    if (Motion.reduced(context)) return;
    _pop.value = 0.7;
    _pop.animateWith(SpringSimulation(Motion.bouncy, 0.7, 1, 6));
  }

  @override
  void dispose() {
    _hold.dispose();
    _pop.dispose();
    super.dispose();
  }

  void _start(PointerDownEvent e) {
    _undoOnUp = widget.done;
    if (widget.done) return;
    _down = e.position;
    HapticFeedback.selectionClick();
    _hold.forward();
  }

  void _cancel() {
    if (_down == null) return;
    _down = null;
    if (_hold.isAnimating) _hold.animateBack(0, duration: const Duration(milliseconds: 180));
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Semantics(
      button: true,
      label: widget.label,
      onTap: widget.done ? widget.onUndo : widget.onComplete,
      excludeSemantics: true,
      child: Listener(
        onPointerDown: _start,
        onPointerMove: (e) {
          if (_down != null && (e.position - _down!).distance > 14) _cancel();
        },
        onPointerUp: (_) {
          if (_undoOnUp && widget.done) {
            _undoOnUp = false;
            widget.onUndo();
            return;
          }
          _cancel();
        },
        onPointerCancel: (_) => _cancel(),
        child: AnimatedBuilder(
          animation: Listenable.merge([_hold, _pop]),
          builder: (context, _) {
            final hold = _hold.value;
            return Transform.scale(
              scale: (1 - hold * 0.1) * _pop.value,
              child: SizedBox(
                width: 54,
                height: 54,
                child: CustomPaint(
                  painter: _HoldPainter(progress: hold, colors: b.ringColors),
                  child: Padding(
                    padding: const EdgeInsets.all(5),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 300),
                      decoration: BoxDecoration(
                        gradient: widget.done ? b.heroGradient : null,
                        color: widget.done ? null : Color.lerp(g.secondary, b.soft, hold),
                        borderRadius: BorderRadius.circular(16),
                        boxShadow: widget.done ? b.lift : null,
                      ),
                      child: Center(
                        child: TweenAnimationBuilder<double>(
                          tween: Tween(begin: widget.done ? 0 : 1, end: widget.done ? 1 : 0),
                          duration: const Duration(milliseconds: 420),
                          curve: Curves.easeOutCubic,
                          builder: (context, t, _) => CustomPaint(
                            size: const Size.square(24),
                            painter: _CheckPainter(
                              progress: widget.done ? t : 1,
                              color: widget.done ? b.fillForeground : g.mutedForeground.withValues(alpha: 0.6),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _HoldPainter extends CustomPainter {
  _HoldPainter({required this.progress, required this.colors});
  final double progress;
  final List<Color> colors;

  @override
  void paint(Canvas canvas, Size size) {
    if (progress <= 0) return;
    final rect = Rect.fromLTWH(1.5, 1.5, size.width - 3, size.height - 3);
    final rrect = RRect.fromRectAndRadius(rect, const Radius.circular(19));
    final path = Path()..addRRect(rrect);
    final metric = path.computeMetrics().first;
    final part = metric.extractPath(0, metric.length * progress);
    canvas.drawPath(
      part,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..strokeCap = StrokeCap.round
        ..shader = SweepGradient(colors: [...colors, colors.first]).createShader(rect),
    );
  }

  @override
  bool shouldRepaint(_HoldPainter old) => old.progress != progress;
}

/// El check se dibuja como trazo.
class _CheckPainter extends CustomPainter {
  _CheckPainter({required this.progress, required this.color});
  final double progress;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final path = Path()
      ..moveTo(w * 0.18, w * 0.52)
      ..lineTo(w * 0.42, w * 0.74)
      ..lineTo(w * 0.84, w * 0.28);
    final metric = path.computeMetrics().first;
    canvas.drawPath(
      metric.extractPath(0, metric.length * progress.clamp(0.0, 1.0)),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3.2
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..color = color,
    );
  }

  @override
  bool shouldRepaint(_CheckPainter old) => old.progress != progress || old.color != color;
}

class _NumberField extends StatefulWidget {
  const _NumberField({
    super.key,
    required this.value,
    required this.onChanged,
    required this.label,
    required this.unit,
    this.decimals = false,
    this.big = false,
  });

  /// En la serie actual los números van más grandes.
  final bool big;
  final double? value;
  final ValueChanged<double?> onChanged;
  final String label;
  final String unit;
  final bool decimals;

  @override
  State<_NumberField> createState() => _NumberFieldState();
}

class _NumberFieldState extends State<_NumberField> {
  late final _text = TextEditingController(text: _fmt(widget.value));
  final _focus = FocusNode();

  String _fmt(double? v) => v == null ? '' : decimal(v);

  @override
  void initState() {
    super.initState();
    _focus.addListener(() => setState(() {}));
  }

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
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final focused = _focus.hasFocus;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 3),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        decoration: BoxDecoration(
          color: focused ? g.card : g.muted.withValues(alpha: b.dark ? 0.9 : 1),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: focused ? b.primary : Colors.transparent, width: 2),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _text,
              focusNode: _focus,
              textAlign: TextAlign.center,
              keyboardType: TextInputType.numberWithOptions(decimal: widget.decimals),
              inputFormatters: [FilteringTextInputFormatter.allow(RegExp(widget.decimals ? r'[0-9.,]' : r'[0-9]'))],
              style: TextStyle(
                fontSize: widget.big ? 26 : 20,
                fontWeight: FontWeight.w800,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
              decoration: InputDecoration(
                isDense: true,
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: const EdgeInsets.only(top: 8, bottom: 0),
                semanticCounterText: widget.label,
              ),
              onChanged: (t) => widget.onChanged(double.tryParse(t.replaceAll(',', '.'))),
            ),
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                widget.unit,
                style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: g.mutedForeground),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TrainerNote extends StatelessWidget {
  const _TrainerNote({required this.name, required this.note});
  final String name;
  final String note;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final ai = name == 'tu entrenador IA';
    final initials = ai ? '' : name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0]).join().toUpperCase();
    return Container(
      key: const Key('trainer-note'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: b.soft.withValues(alpha: b.dark ? 0.5 : 0.7),
        borderRadius: const BorderRadius.only(
          topLeft: Radius.circular(6),
          topRight: Radius.circular(22),
          bottomLeft: Radius.circular(22),
          bottomRight: Radius.circular(22),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(gradient: b.heroGradient, shape: BoxShape.circle),
            child: ai
                ? Icon(Icons.auto_awesome_rounded, size: 17, color: b.fillForeground)
                : Text(
                    initials.isEmpty ? '?' : initials,
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: b.fillForeground),
                  ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: '${name.isEmpty ? 'Tu entrenador' : ai ? 'Tu entrenador IA' : name.split(' ').first}: ',
                    style: TextStyle(fontWeight: FontWeight.w800, color: b.softForeground),
                  ),
                  TextSpan(
                    text: note,
                    style: TextStyle(color: b.softForeground),
                  ),
                ],
              ),
              style: const TextStyle(fontSize: 14, height: 1.35),
            ),
          ),
        ],
      ),
    );
  }
}

class _ExerciseTimeline extends StatelessWidget {
  const _ExerciseTimeline({required this.c});
  final SessionController c;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final list = c.day.exercises;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Padding(
          padding: EdgeInsets.only(left: 4, bottom: 10),
          child: Text('Ejercicios de hoy', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
        ),
        for (var i = 0; i < list.length; i++)
          Builder(
            builder: (context) {
              final re = list[i];
              final sets = c.setsOf(re);
              final done = sets.where((s) => s.done).length;
              final complete = c.exerciseDone(re);
              final selected = i == c.exerciseIndex;
              return IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SizedBox(
                      width: 34,
                      child: Column(
                        children: [
                          Expanded(child: Container(width: 2, color: i == 0 ? Colors.transparent : g.border)),
                          AnimatedContainer(
                            duration: const Duration(milliseconds: 450),
                            curve: Motion.bouncyCurve,
                            width: selected ? 26 : 22,
                            height: selected ? 26 : 22,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              gradient: complete ? b.heroGradient : null,
                              color: complete ? null : g.card,
                              border: complete ? null : Border.all(color: selected ? b.fill : g.input, width: selected ? 3 : 2),
                              boxShadow: complete || selected ? [BoxShadow(color: b.glow, blurRadius: 10)] : null,
                            ),
                            child: complete ? Icon(Icons.check_rounded, size: 14, color: b.fillForeground) : null,
                          ),
                          Expanded(child: Container(width: 2, color: i == list.length - 1 ? Colors.transparent : g.border)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: Pressable(
                          scale: 0.97,
                          onTap: () => c.selectExercise(i),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 300),
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                            decoration: BoxDecoration(
                              color: selected ? b.soft.withValues(alpha: b.dark ? 0.55 : 0.8) : g.card,
                              borderRadius: BorderRadius.circular(18),
                              border: Border.all(
                                color: selected
                                    ? b.fill.withValues(alpha: 0.3)
                                    : (b.dark ? Colors.white.withValues(alpha: 0.05) : g.border),
                              ),
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    re.exercise.name,
                                    style: TextStyle(fontWeight: FontWeight.w700, color: selected ? b.softForeground : g.foreground),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  '$done/${sets.length}',
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w800,
                                    color: complete ? b.primary : g.mutedForeground,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
      ],
    );
  }
}

/// Descanso a pantalla completa: vidrio oscuro, anillo que respira y cuenta regresiva grande.
class _RestOverlay extends StatefulWidget {
  const _RestOverlay({super.key, required this.c});
  final SessionController c;

  @override
  State<_RestOverlay> createState() => _RestOverlayState();
}

class _RestOverlayState extends State<_RestOverlay> with SingleTickerProviderStateMixin {
  Timer? _tick;
  int _lastSecond = -1;
  int _shown = -1;
  bool _descending = true;
  late final AnimationController _breath = AnimationController(vsync: this, duration: const Duration(seconds: 8));

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(milliseconds: 250), (_) {
      final c = widget.c;
      if (c.restEndsAt == null) return;
      final left = c.restRemaining;
      if (left <= 0) {
        HapticFeedback.vibrate();
        Future<void>.delayed(const Duration(milliseconds: 400), HapticFeedback.vibrate);
        c.skipRest();
      } else {
        if (left <= 3 && left != _lastSecond) HapticFeedback.lightImpact();
        _lastSecond = left;
        setState(() {});
      }
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _breath.stop();
    } else if (!_breath.isAnimating) {
      _breath.repeat();
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    _breath.dispose();
    super.dispose();
  }

  WorkoutSet? _nextSet() {
    final c = widget.c;
    for (final re in [c.current, ...c.day.exercises]) {
      for (final s in c.setsOf(re)) {
        if (!s.done) return s;
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final c = widget.c;
    final left = c.restRemaining;
    // Con +15 s la cuenta sube: las cifras entran desde abajo en vez de caer.
    if (_shown != -1 && left != _shown) _descending = left < _shown;
    _shown = left;
    final progress = c.restTotal == 0 ? 0.0 : (left / c.restTotal).clamp(0.0, 1.0);
    final next = _nextSet();
    final nextRe = next == null ? null : c.day.exercises.firstWhere((e) => e.id == next.routineExerciseId);
    const white = Colors.white;
    // "Atrás" durante el descanso cierra el descanso; no saca de la sesión.
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) c.skipRest();
      },
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 28, sigmaY: 28),
        // La sesión se ve desenfocada detrás de una noche teñida con la marca: arriba el tono
        // profundo, abajo casi negro.
        child: Container(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [
                Color.lerp(_night, b.deepTone, 0.55)!.withValues(alpha: 0.88),
                Color.lerp(_night, b.fill, 0.18)!.withValues(alpha: 0.86),
                _night.withValues(alpha: 0.94),
              ],
              stops: const [0, 0.45, 1],
            ),
          ),
          child: SafeArea(
            // En pantallas bajas el anillo se achica y el resumen de la sesión se omite.
            child: LayoutBuilder(
              builder: (context, box) {
                final ring = (box.maxHeight * 0.34).clamp(170.0, 250.0);
                // Con la letra grande hace falta más alto para el resumen de la sesión.
                final roomy = box.maxHeight >= 680 * MediaQuery.textScalerOf(context).scale(1);
                return Column(
                  children: [
                    const Spacer(flex: 2),
                    Text(
                      'Descanso',
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, letterSpacing: 3, color: white.withValues(alpha: 0.7)),
                    ),
                    const SizedBox(height: 24),
                    AnimatedBuilder(
                      animation: _breath,
                      builder: (context, child) {
                        // Inhala 4 s, exhala 4 s.
                        final phase = math.sin(_breath.value * 2 * math.pi - math.pi / 2) * 0.5 + 0.5;
                        return Stack(
                          alignment: Alignment.center,
                          children: [
                            Container(
                              width: ring * 1.2 * (1 + 0.15 * phase),
                              height: ring * 1.2 * (1 + 0.15 * phase),
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                gradient: RadialGradient(
                                  colors: [
                                    b.fill.withValues(alpha: 0.35 + 0.15 * phase),
                                    b.fill.withValues(alpha: 0),
                                  ],
                                ),
                              ),
                            ),
                            Transform.scale(scale: 1 + 0.035 * phase, child: child),
                          ],
                        );
                      },
                      child: GlowRing(
                        value: progress,
                        colors: b.ringColors.map((col) => Color.lerp(col, white, 0.15)!).toList(),
                        track: white.withValues(alpha: 0.10),
                        size: ring,
                        stroke: 14,
                        duration: const Duration(milliseconds: 900),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            TickingNumber(
                              clock(left),
                              descending: _descending,
                              style: const TextStyle(fontSize: 68, fontWeight: FontWeight.w800, letterSpacing: -2, color: white),
                            ),
                            const SizedBox(height: 6),
                            AnimatedBuilder(
                              animation: _breath,
                              builder: (context, _) => AnimatedSwitcher(
                                duration: const Duration(milliseconds: 600),
                                child: Text(
                                  Motion.reduced(context) ? 'respira' : (_breath.value < 0.5 ? 'inhala…' : 'exhala…'),
                                  key: ValueKey(_breath.value < 0.5),
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: white.withValues(alpha: 0.65)),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 32),
                    if (next != null && nextRe != null) _NextUp(re: nextRe, set: next, total: c.setsOf(nextRe).length),
                    if (roomy) ...[const SizedBox(height: 14), _SessionSoFar(c: c)],
                    const Spacer(flex: 3),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
                      child: Row(
                        children: [
                          Expanded(
                            child: Pressable(
                              onTap: () => c.addRest(15),
                              child: Container(
                                height: 58,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: white.withValues(alpha: 0.10),
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(color: white.withValues(alpha: 0.12)),
                                ),
                                child: const Text(
                                  '+15 s',
                                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: white),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Semantics(
                              button: true,
                              child: Pressable(
                                key: const Key('skip-rest'),
                                onTap: c.skipRest,
                                child: Container(
                                  height: 58,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(color: white, borderRadius: BorderRadius.circular(20)),
                                  child: const Text(
                                    'Saltar',
                                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: _night),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

/// Lo que sigue tras el descanso: miniatura del ejercicio, nombre grande y la carga.
class _NextUp extends StatelessWidget {
  const _NextUp({required this.re, required this.set, required this.total});
  final RoutineExercise re;
  final WorkoutSet set;
  final int total;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    const white = Colors.white;
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 24),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: white.withValues(alpha: 0.09),
        borderRadius: BorderRadius.circular(26),
        border: Border.all(color: white.withValues(alpha: 0.12)),
      ),
      child: Row(
        children: [
          // Miniatura: la marca con el ejercicio; aquí irá el póster de la demostración 3D.
          Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(
              gradient: b.heroGradient,
              borderRadius: BorderRadius.circular(20),
              boxShadow: b.lift,
            ),
            child: Icon(Icons.fitness_center_rounded, color: b.fillForeground, size: 30),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'SIGUE · SERIE ${set.setNumber} DE $total',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1.2, color: white.withValues(alpha: 0.6)),
                ),
                const SizedBox(height: 3),
                Text(
                  re.exercise.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: white, height: 1.15),
                ),
                if (set.weightKg != null || set.reps != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    [if (set.weightKg != null) '${decimal(set.weightKg)} kg', if (set.reps != null) '${set.reps} reps'].join(' × '),
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Color.lerp(b.lightTone, white, 0.45)),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Cómo va la sesión: series hechas, volumen y tiempo.
class _SessionSoFar extends StatelessWidget {
  const _SessionSoFar({required this.c});
  final SessionController c;

  @override
  Widget build(BuildContext context) {
    final w = c.workout;
    if (w == null) return const SizedBox.shrink();
    const white = Colors.white;
    final done = w.sets.where((s) => s.done).toList();
    final volume = done.fold<double>(0, (v, s) => v + (s.weightKg ?? 0) * (s.reps ?? 0));
    final minutes = DateTime.now().difference(w.startedAt).inMinutes;
    Widget stat(String value, String label) => Expanded(
      child: Column(
        children: [
          RollingNumber(
            value,
            fromZero: false,
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: white, letterSpacing: -0.5),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: white.withValues(alpha: 0.55)),
          ),
        ],
      ),
    );
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 24),
      padding: const EdgeInsets.symmetric(vertical: 14),
      decoration: BoxDecoration(color: white.withValues(alpha: 0.05), borderRadius: BorderRadius.circular(22)),
      child: Row(
        children: [
          stat('${done.length}/${w.sets.length}', 'series'),
          stat(number(volume), 'kg de volumen'),
          minutes < 1 ? stat('<1', 'minuto') : stat('$minutes', minutes == 1 ? 'minuto' : 'minutos'),
        ],
      ),
    );
  }
}

/// Aviso de récord que baja desde arriba con resorte.
class _RecordBanner extends StatefulWidget {
  const _RecordBanner({required this.text});
  final String? text;

  @override
  State<_RecordBanner> createState() => _RecordBannerState();
}

class _RecordBannerState extends State<_RecordBanner> {
  /// Mientras el aviso se va, sigue mostrando su texto (no se vacía a mitad de la salida).
  String _last = '';

  @override
  Widget build(BuildContext context) {
    final text = widget.text;
    if (text != null) _last = text;
    final top = MediaQuery.paddingOf(context).top;
    return AnimatedPositioned(
      duration: const Duration(milliseconds: 700),
      curve: text == null ? Curves.easeInCubic : Motion.bouncyCurve,
      left: 20,
      right: 20,
      top: text == null ? -120 : top + 12,
      child: IgnorePointer(
        child: Container(
          key: const Key('record-banner'),
          padding: const EdgeInsets.fromLTRB(14, 12, 18, 12),
          decoration: BoxDecoration(
            gradient: const LinearGradient(colors: [Color(0xffffe082), Color(0xffffb300)]),
            borderRadius: BorderRadius.circular(22),
          ),
          child: Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: const BoxDecoration(color: Color(0x33ffffff), shape: BoxShape.circle),
                child: const Icon(Icons.emoji_events_rounded, color: Color(0xff5d3a00)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      '¡Nuevo récord!',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xff3e2600)),
                    ),
                    Text(
                      _last,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xff5d3a00)),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Resumen al terminar: medalla, números que ruedan, récords y confeti.
class SummaryView extends StatefulWidget {
  const SummaryView({super.key, required this.summary, required this.dayName});
  final WorkoutSummary summary;
  final String dayName;

  @override
  State<SummaryView> createState() => _SummaryViewState();
}

class _SummaryViewState extends State<SummaryView> {
  final _confetti = ConfettiController();

  @override
  void initState() {
    super.initState();
    Future<void>.delayed(const Duration(milliseconds: 450), () {
      if (!mounted) return;
      _confetti.burst(origin: const Offset(0.5, 0.25), count: widget.summary.newRecords.isEmpty ? 80 : 160, power: 1.1);
      HapticFeedback.mediumImpact();
    });
  }

  @override
  void dispose() {
    _confetti.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final s = widget.summary;
    const white = Colors.white;
    Widget stat(int i, String value, String unit, String label) => Expanded(
      child: Entrance(
        index: i,
        delay: const Duration(milliseconds: 500),
        child: Container(
          margin: const EdgeInsets.symmetric(horizontal: 5),
          padding: const EdgeInsets.symmetric(vertical: 16),
          decoration: BoxDecoration(
            color: white.withValues(alpha: 0.09),
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: white.withValues(alpha: 0.1)),
          ),
          child: Column(
            children: [
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    RollingNumber(
                      value,
                      style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: white, letterSpacing: -0.8),
                    ),
                    if (unit.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(left: 3, bottom: 3),
                        child: Text(
                          unit,
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: white.withValues(alpha: 0.75)),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 4),
              Text(
                label,
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: white.withValues(alpha: 0.6)),
              ),
            ],
          ),
        ),
      ),
    );
    return Material(
      color: _night,
      child: Confetti(
        controller: _confetti,
        colors: b.ringColors,
        child: Stack(
          children: [
            Positioned(
              left: 0,
              right: 0,
              top: 0,
              height: 520,
              // La malla se disuelve en la noche, sin costura.
              child: ShaderMask(
                blendMode: BlendMode.dstIn,
                shaderCallback: (r) => const LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Colors.white, Colors.white, Colors.transparent],
                  stops: [0, 0.4, 1],
                ).createShader(r),
                child: const BrandMesh(),
              ),
            ),
            SafeArea(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    // El contenido queda centrado en la pantalla; si no entra (pantalla chica,
                    // muchos récords) se desplaza, y "Listo" queda siempre abajo a mano.
                    child: LayoutBuilder(
                      builder: (context, box) => SingleChildScrollView(
                        key: const Key('summary'),
                        padding: const EdgeInsets.fromLTRB(20, 24, 20, 12),
                        child: ConstrainedBox(
                          constraints: BoxConstraints(minHeight: math.max(0, box.maxHeight - 36)),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Center(child: _Medal(size: 170)),
                              const SizedBox(height: 22),
                              Entrance(
                                index: 0,
                                delay: const Duration(milliseconds: 300),
                                child: const Text(
                                  '¡Sesión terminada!',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(fontSize: 32, fontWeight: FontWeight.w800, letterSpacing: -1, color: white),
                                ),
                              ),
                              Entrance(
                                index: 1,
                                delay: const Duration(milliseconds: 300),
                                child: Text(
                                  widget.dayName,
                                  textAlign: TextAlign.center,
                                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: white.withValues(alpha: 0.7)),
                                ),
                              ),
                              const SizedBox(height: 26),
                              Row(
                                children: [
                                  stat(0, '${s.minutes}', 'min', 'Duración'),
                                  stat(1, '${s.setsDone}/${s.setsTotal}', '', 'Series'),
                                  stat(2, number(s.volumeKg), 'kg', 'Volumen'),
                                ],
                              ),
                              if (s.newRecords.isNotEmpty) ...[
                                const SizedBox(height: 18),
                                for (var i = 0; i < s.newRecords.length; i++)
                                  Entrance(
                                    index: i + 3,
                                    delay: const Duration(milliseconds: 500),
                                    child: Container(
                                      margin: const EdgeInsets.only(bottom: 10),
                                      padding: const EdgeInsets.all(14),
                                      decoration: BoxDecoration(
                                        gradient: LinearGradient(
                                          colors: [
                                            const Color(0xffffb300).withValues(alpha: 0.28),
                                            const Color(0xffffb300).withValues(alpha: 0.08),
                                          ],
                                        ),
                                        borderRadius: BorderRadius.circular(20),
                                        border: Border.all(color: const Color(0xffffd54f).withValues(alpha: 0.4)),
                                      ),
                                      child: Row(
                                        children: [
                                          const Icon(Icons.emoji_events_rounded, color: Color(0xffffd54f), size: 28),
                                          const SizedBox(width: 12),
                                          Expanded(
                                            child: Text(
                                              'Nuevo récord en ${s.newRecords[i].name}: ${decimal(s.newRecords[i].weightKg)} kg',
                                              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: white),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                              ],
                              if (!s.synced) ...[
                                const SizedBox(height: 12),
                                const Notice(
                                  icon: Icons.cloud_off_rounded,
                                  text: 'Quedó guardada en el teléfono. Se enviará cuando tengas conexión.',
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                    child: Entrance(
                      index: 6,
                      delay: const Duration(milliseconds: 500),
                      child: Pressable(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          height: 60,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: white,
                            borderRadius: BorderRadius.circular(20),
                            boxShadow: b.lift,
                          ),
                          child: const Text(
                            'Listo',
                            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: _night),
                          ),
                        ),
                      ),
                    ),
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

/// Medalla con la marca: entra girando con rebote y un brillo la recorre.
class _Medal extends StatefulWidget {
  const _Medal({required this.size});
  final double size;

  @override
  State<_Medal> createState() => _MedalState();
}

class _MedalState extends State<_Medal> with TickerProviderStateMixin {
  late final AnimationController _shine = AnimationController(vsync: this, duration: const Duration(milliseconds: 2600));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _shine.stop();
    } else if (!_shine.isAnimating) {
      _shine.repeat();
    }
  }

  @override
  void dispose() {
    _shine.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final medal = AnimatedBuilder(
      animation: _shine,
      builder: (context, _) => CustomPaint(
        size: Size.square(widget.size),
        painter: _MedalPainter(colors: b.ringColors, deep: b.deepTone, shine: _shine.value),
        child: SizedBox.square(
          dimension: widget.size,
          child: Icon(Icons.emoji_events_rounded, size: widget.size * 0.34, color: Colors.white),
        ),
      ),
    );
    if (Motion.reduced(context)) return medal;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 1400),
      curve: const SpringCurve(SpringDescription(mass: 1, stiffness: 180, damping: 11), 1.6),
      builder: (context, t, child) => Transform(
        alignment: Alignment.center,
        transform: Matrix4.identity()
          ..setEntry(3, 2, 0.0015)
          ..rotateY((1 - t) * math.pi * 1.2)
          ..scaleByDouble(0.3 + 0.7 * t, 0.3 + 0.7 * t, 1, 1),
        child: child,
      ),
      child: medal,
    );
  }
}

class _MedalPainter extends CustomPainter {
  _MedalPainter({required this.colors, required this.deep, required this.shine});
  final List<Color> colors;
  final Color deep;
  final double shine;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.width * 0.40;
    // Cintas.
    final ribbon = Paint()..color = deep;
    for (final dir in [-1.0, 1.0]) {
      final path = Path()
        ..moveTo(c.dx + dir * r * 0.15, c.dy + r * 0.4)
        ..lineTo(c.dx + dir * r * 0.75, c.dy + r * 1.25)
        ..lineTo(c.dx + dir * r * 0.45, c.dy + r * 1.18)
        ..lineTo(c.dx + dir * r * 0.32, c.dy + r * 1.42)
        ..lineTo(c.dx - dir * r * 0.15, c.dy + r * 0.55)
        ..close();
      canvas.drawPath(path, ribbon);
    }
    // Halo.
    canvas.drawCircle(
      c,
      r * 1.15,
      Paint()
        ..color = colors[1].withValues(alpha: 0.45)
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, r * 0.35),
    );
    final disc = Rect.fromCircle(center: c, radius: r);
    canvas.drawCircle(
      c,
      r,
      Paint()
        ..shader = SweepGradient(
          colors: [colors[0], Colors.white.withValues(alpha: 0.9), colors[1], colors[2], colors[0]],
          stops: const [0, 0.12, 0.4, 0.75, 1],
          transform: GradientRotation(shine * 2 * math.pi),
        ).createShader(disc),
    );
    canvas.drawCircle(
      c,
      r * 0.78,
      Paint()..shader = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [colors[1], deep]).createShader(disc),
    );
    // Brillo que cruza.
    canvas.save();
    canvas.clipPath(Path()..addOval(disc));
    final x = -r * 2 + shine * r * 5;
    canvas.drawRect(
      Rect.fromLTWH(c.dx + x - r, c.dy - r, r * 0.5, r * 2),
      Paint()
        ..shader = LinearGradient(
          colors: [Colors.white.withValues(alpha: 0), Colors.white.withValues(alpha: 0.35), Colors.white.withValues(alpha: 0)],
        ).createShader(Rect.fromLTWH(c.dx + x - r, c.dy - r, r * 0.5, r * 2)),
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(_MedalPainter old) => old.shine != shine || old.deep != deep;
}
