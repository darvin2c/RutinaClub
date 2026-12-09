import 'package:animations/animations.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:material_ui/material_ui.dart';

/// Lenguaje de movimiento de la app: resortes, no curvas lineales.
abstract final class Motion {
  /// El sistema pide reducir movimiento: todo aparece directo, sin bucles.
  static bool reduced(BuildContext context) => MediaQuery.maybeDisableAnimationsOf(context) ?? false;

  /// Rápido y firme: botones, indicadores.
  static const snappy = SpringDescription(mass: 1, stiffness: 420, damping: 30);

  /// Con rebote: entradas, celebraciones.
  static const bouncy = SpringDescription(mass: 1, stiffness: 240, damping: 17);

  /// Suave: anillos y barras que se llenan.
  static const gentle = SpringDescription(mass: 1, stiffness: 90, damping: 15);

  static const stagger = Duration(milliseconds: 55);

  static const snappyCurve = SpringCurve(snappy, 0.55);
  static const bouncyCurve = SpringCurve(bouncy, 0.9);
  static const gentleCurve = SpringCurve(gentle, 1.3);
}

/// Una curva que sigue la física de un resorte (puede pasarse de 1 y volver).
class SpringCurve extends Curve {
  const SpringCurve(this.spring, this.seconds);

  final SpringDescription spring;

  /// Tiempo real del resorte que cubre la animación completa.
  final double seconds;

  @override
  double transformInternal(double t) => SpringSimulation(spring, 0, 1, 0).x(t * seconds);
}

/// Marca la pantalla que está entrando con su transición (las pestañas). Lo que se arma mientras
/// tanto no hace su cascada: la transición ya es su entrada, y aparecer desde cero sobre el fondo
/// opaco de la nueva dejaba un cuadro casi vacío.
class RouteEntering extends InheritedWidget {
  const RouteEntering({super.key, required this.entering, required super.child});
  final bool entering;

  static bool of(BuildContext context) => context.getInheritedWidgetOfExactType<RouteEntering>()?.entering ?? false;

  @override
  bool updateShouldNotify(RouteEntering old) => false;
}

/// Entrada escalonada: sube y aparece con resorte según su posición [index]. Si nace mientras su
/// pantalla entra con una transición ([RouteEntering]) aparece ya en su lugar; lo que llega
/// después (datos que tardan) sí entra en cascada.
class Entrance extends StatefulWidget {
  const Entrance({super.key, required this.index, required this.child, this.dy = 28, this.delay = Duration.zero});

  final int index;
  final Widget child;
  final double dy;
  final Duration delay;

  @override
  State<Entrance> createState() => _EntranceState();
}

class _EntranceState extends State<Entrance> {
  /// Se decide una vez, al nacer: si cambiara al terminar la transición, la cascada empezaría
  /// recién ahí.
  bool? _still;

  @override
  Widget build(BuildContext context) {
    final still = _still ??= RouteEntering.of(context);
    if (still || Motion.reduced(context)) return widget.child;
    return widget.child
        .animate(delay: widget.delay + Motion.stagger * widget.index)
        .fadeIn(duration: 320.ms, curve: Curves.easeOut)
        .moveY(begin: widget.dy, end: 0, duration: 820.ms, curve: Motion.bouncyCurve)
        .scaleXY(begin: 0.97, end: 1, duration: 820.ms, curve: Motion.bouncyCurve);
  }
}

/// Se encoge al tocar y vuelve con resorte; vibra suave.
class Pressable extends StatefulWidget {
  const Pressable({super.key, required this.child, this.onTap, this.scale = 0.95, this.haptic = true});

  final Widget child;
  final VoidCallback? onTap;
  final double scale;
  final bool haptic;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> with SingleTickerProviderStateMixin {
  late final _c = AnimationController.unbounded(vsync: this, value: 1);

  void _to(double target, {double velocity = 0}) {
    if (Motion.reduced(context)) {
      _c.value = target;
      return;
    }
    _c.animateWith(SpringSimulation(Motion.snappy, _c.value, target, velocity));
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: enabled ? (_) => _to(widget.scale) : null,
      onTapCancel: enabled ? () => _to(1) : null,
      onTapUp: enabled ? (_) => _to(1, velocity: 2) : null,
      onTap: enabled
          ? () {
              if (widget.haptic) HapticFeedback.lightImpact();
              widget.onTap!();
            }
          : null,
      child: AnimatedBuilder(
        animation: _c,
        builder: (context, child) => Transform.scale(scale: _c.value, child: child),
        child: widget.child,
      ),
    );
  }
}

/// Cambia un contenido por otro SIN cruce: el viejo se va del todo antes de que entre el nuevo
/// (eje compartido de Material). Con un fundido cruzado se ven los dos encimados un instante.
/// [axis] vertical por defecto (textos que ruedan); null = solo fundido con escala.
class Swap extends StatelessWidget {
  const Swap({
    super.key,
    required this.child,
    this.axis = SharedAxisTransitionType.vertical,
    this.duration = const Duration(milliseconds: 360),
    this.reverse = false,
    this.alignment = Alignment.centerLeft,
  });

  final Widget child;
  final SharedAxisTransitionType? axis;
  final Duration duration;
  final bool reverse;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) => PageTransitionSwitcher(
    duration: Motion.reduced(context) ? Duration.zero : duration,
    reverse: reverse,
    layoutBuilder: (entries) => Stack(alignment: alignment, children: entries),
    transitionBuilder: (child, a, b) => axis == null
        ? FadeThroughTransition(animation: a, secondaryAnimation: b, fillColor: Colors.transparent, child: child)
        : SharedAxisTransition(animation: a, secondaryAnimation: b, transitionType: axis!, fillColor: Colors.transparent, child: child),
    child: child,
  );
}

/// Aparece "brotando" (escala con rebote desde chico, sin fundido): nunca se ve apagado a mitad.
class PopIn extends StatelessWidget {
  const PopIn({super.key, required this.index, required this.child, this.delay = Duration.zero});
  final int index;
  final Widget child;
  final Duration delay;

  @override
  Widget build(BuildContext context) {
    if (Motion.reduced(context)) return child;
    return child.animate(delay: delay + const Duration(milliseconds: 35) * index).scaleXY(begin: 0, end: 1, duration: 620.ms, curve: Motion.bouncyCurve);
  }
}

/// Lo que ya se mostró en esta sesión, por un nombre estable ("streak", "today.kcal"…).
///
/// Las cifras que ruedan, los anillos y las barras se animan la primera vez que muestran un valor
/// en la sesión o cuando el valor cambia. Al volver a una pestaña ya vista, el valor aparece
/// quieto: la pestaña se arma de nuevo, pero lo que muestra no es nuevo. Se olvida al entrar o
/// salir de una cuenta.
abstract final class Shown {
  static final _values = <String, Object>{};

  /// Animaciones de cifras, anillos y barras empezadas (para las pruebas).
  @visibleForTesting
  static int starts = 0;

  /// Una cifra, anillo o barra empezó a animarse.
  static void started() => starts++;

  /// Anota [value] como lo mostrado en [id] y devuelve lo que se había mostrado antes (null si
  /// nunca se mostró).
  static Object? swap(String id, Object value) {
    final before = _values[id];
    _values[id] = value;
    return before;
  }

  static void forget() => _values.clear();
}

/// Como [TweenAnimationBuilder] desde [from], pero recuerda el valor en [memory]: al volver a
/// armarse parte de lo último que se mostró, así que si no cambió no se mueve.
class ShownTween extends StatefulWidget {
  const ShownTween({
    super.key,
    required this.memory,
    required this.value,
    required this.from,
    required this.duration,
    required this.curve,
    required this.builder,
  });

  final String? memory;
  final double value;
  final double from;
  final Duration duration;
  final Curve curve;
  final Widget Function(BuildContext context, double value) builder;

  @override
  State<ShownTween> createState() => _ShownTweenState();
}

class _ShownTweenState extends State<ShownTween> {
  late double _begin;

  @override
  void initState() {
    super.initState();
    final before = widget.memory == null ? null : Shown.swap(widget.memory!, widget.value);
    _begin = before is double ? before : widget.from;
    if (_begin != widget.value) Shown.started();
  }

  @override
  void didUpdateWidget(ShownTween old) {
    super.didUpdateWidget(old);
    if (widget.memory != null) Shown.swap(widget.memory!, widget.value);
    if (old.value != widget.value) Shown.started();
  }

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: _begin, end: widget.value),
    duration: widget.duration,
    curve: widget.curve,
    builder: (context, v, _) => widget.builder(context, v),
  );
}
