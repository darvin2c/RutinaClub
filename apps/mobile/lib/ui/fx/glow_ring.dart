import 'dart:math' as math;

import 'package:flutter/foundation.dart' show listEquals;

import 'package:material_ui/material_ui.dart';

import 'motion.dart';

/// Anillo de progreso: degradado cónico, punta con brillo y vuelta extra si se pasa de 1.
/// Se llena con resorte al aparecer y cada vez que cambia [value].
class GlowRing extends StatelessWidget {
  const GlowRing({
    super.key,
    required this.value,
    required this.colors,
    required this.track,
    this.size = 160,
    this.stroke = 18,
    this.child,
    this.glow = true,
    this.duration = const Duration(milliseconds: 1500),
    this.memory,
  });

  /// Recuerda el valor en la sesión ([Shown]): al volver a armarse no se llena de nuevo.
  final String? memory;

  /// 0 a 1 (puede pasar de 1: se dibuja la vuelta extra).
  final double value;
  final List<Color> colors;
  final Color track;
  final double size;
  final double stroke;
  final Widget? child;
  final bool glow;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    final target = value.isFinite ? value.clamp(0.0, 2.0) : 0.0;
    Widget ring(double v) => CustomPaint(
          size: Size.square(size),
          painter: RingPainter(value: v, colors: colors, track: track, stroke: stroke, glow: glow),
          child: SizedBox.square(dimension: size, child: Center(child: child)),
        );
    if (Motion.reduced(context)) return ring(target);
    return ShownTween(
      memory: memory,
      value: target.toDouble(),
      from: 0,
      duration: duration,
      curve: Motion.gentleCurve,
      builder: (context, v) => ring(math.max(0, v)),
    );
  }
}

class RingPainter extends CustomPainter {
  /// Lo que pasa de la meta: ámbar (igual en todas las marcas).
  static const overLight = Color(0xFFFFC15C);
  static const overColor = Color(0xFFF07A2B);

  RingPainter({required this.value, required this.colors, required this.track, required this.stroke, this.glow = true});

  final double value;
  final List<Color> colors;
  final Color track;
  final double stroke;
  final bool glow;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = (size.shortestSide - stroke) / 2;
    final rect = Rect.fromCircle(center: c, radius: r);
    canvas.drawCircle(
      c,
      r,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..color = track,
    );
    if (value <= 0.001) return;

    const start = -math.pi / 2;
    final first = math.min(value, 1.0);
    final sweep = first * 2 * math.pi;
    final shader = SweepGradient(
      colors: colors,
      stops: [for (var i = 0; i < colors.length; i++) i / (colors.length - 1)],
      endAngle: math.max(sweep, 0.01),
      transform: const GradientRotation(start),
    ).createShader(rect);

    final arc = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round
      ..shader = shader;

    if (glow) {
      canvas.drawArc(
        rect,
        start,
        sweep,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..strokeCap = StrokeCap.round
          ..color = colors[colors.length ~/ 2].withValues(alpha: 0.35)
          ..maskFilter = MaskFilter.blur(BlurStyle.normal, stroke * 0.6),
      );
    }
    canvas.drawArc(rect, start, sweep, false, arc);
    // La tapa redonda del inicio cae antes del ángulo 0 y el degradado la pintaría con el último
    // color (una mancha oscura arriba): se repinta con el primero.
    final head = Offset(c.dx, c.dy - r);
    canvas.drawCircle(head, stroke / 2, Paint()..color = colors.first);

    // Vuelta extra (pasarse de la meta): en ámbar, para que se lea "te pasaste" de un vistazo
    // (en el tono de la marca se confundía con la primera vuelta), con sombra en la punta.
    if (value > 1) {
      final extra = (value - 1).clamp(0.0, 1.0) * 2 * math.pi;
      const deep = overColor;
      canvas.drawArc(
        rect,
        start,
        extra,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..strokeCap = StrokeCap.round
          ..shader = SweepGradient(
            colors: const [overLight, deep],
            endAngle: math.max(extra, 0.01),
            transform: const GradientRotation(start),
          ).createShader(rect),
      );
      // Igual que arriba: la tapa de la vuelta extra continúa el final de la primera vuelta.
      canvas.drawCircle(head, stroke / 2, Paint()..color = overLight);
    }

    // Punta: sombra hacia adelante y brillo.
    final end = start + (value > 1 ? (value - 1).clamp(0.0, 1.0) : first) * 2 * math.pi;
    final tip = Offset(c.dx + r * math.cos(end), c.dy + r * math.sin(end));
    final ahead = Offset(math.cos(end + math.pi / 2), math.sin(end + math.pi / 2)) * (stroke * 0.12);
    canvas.drawCircle(
      tip + ahead,
      stroke / 2,
      Paint()
        ..color = Colors.black.withValues(alpha: 0.28)
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, stroke * 0.25),
    );
    canvas.drawCircle(tip, stroke / 2, Paint()..color = value > 1 ? overColor : colors.last);
    if (glow) {
      canvas.drawCircle(
        tip,
        stroke * 0.7,
        Paint()
          ..color = Colors.white.withValues(alpha: 0.35)
          ..maskFilter = MaskFilter.blur(BlurStyle.normal, stroke * 0.5),
      );
    }
    canvas.drawCircle(tip - Offset(stroke * 0.12, stroke * 0.12), stroke * 0.16, Paint()..color = Colors.white.withValues(alpha: 0.85));
  }

  @override
  bool shouldRepaint(RingPainter old) =>
      old.value != value || old.track != track || old.stroke != stroke || !listEquals(old.colors, colors);
}
