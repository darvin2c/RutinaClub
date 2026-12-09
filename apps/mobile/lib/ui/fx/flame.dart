import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'motion.dart';

/// Llama de la racha: parpadea viva y crece con los días. Sin racha queda como brasa gris.
class StreakFlame extends StatefulWidget {
  const StreakFlame({super.key, required this.days, this.size = 36, this.memory});

  /// Recuerda el tamaño en la sesión ([Shown]): al volver a armarse no crece de nuevo.
  final String? memory;

  final int days;
  final double size;

  @override
  State<StreakFlame> createState() => _StreakFlameState();
}

class _StreakFlameState extends State<StreakFlame> with SingleTickerProviderStateMixin {
  late final AnimationController _t = AnimationController(vsync: this, duration: const Duration(milliseconds: 2600));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context) || widget.days == 0) {
      _t.stop();
    } else if (!_t.isAnimating) {
      _t.repeat();
    }
  }

  @override
  void didUpdateWidget(StreakFlame old) {
    super.didUpdateWidget(old);
    if (widget.days > 0 && !_t.isAnimating && !Motion.reduced(context)) _t.repeat();
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final grow = widget.days == 0 ? 0.7 : 0.78 + 0.22 * (math.min(widget.days, 14) / 14);
    return ShownTween(
      memory: widget.memory,
      value: grow,
      from: 0.3,
      duration: const Duration(milliseconds: 1100),
      curve: Motion.bouncyCurve,
      builder: (context, s) => SizedBox.square(
        dimension: widget.size,
        child: CustomPaint(painter: _FlamePainter(_t, scale: s, lit: widget.days > 0)),
      ),
    );
  }
}

class _FlamePainter extends CustomPainter {
  _FlamePainter(this.t, {required this.scale, required this.lit}) : super(repaint: t);

  final Animation<double> t;
  final double scale;
  final bool lit;

  Path _flame(Size s, double sway, double stretch) {
    final w = s.width;
    final h = s.height;
    final tipX = w * 0.5 + sway;
    final tipY = h * (0.04 - stretch);
    return Path()
      ..moveTo(w * 0.5, h)
      ..cubicTo(w * 0.08, h, w * 0.02, h * 0.62, w * 0.22, h * 0.40)
      ..cubicTo(w * 0.30, h * 0.30, w * 0.36, h * 0.45, w * 0.40, h * 0.30)
      ..cubicTo(w * 0.44, h * 0.18, tipX - w * 0.06, h * 0.14, tipX, tipY)
      ..cubicTo(tipX + w * 0.16, h * 0.22, w * 0.98, h * 0.42, w * 0.90, h * 0.68)
      ..cubicTo(w * 0.86, h * 0.94, w * 0.66, h, w * 0.5, h)
      ..close();
  }

  @override
  void paint(Canvas canvas, Size size) {
    final a = t.value * 2 * math.pi;
    final w = size.width;
    final sway = lit ? math.sin(a * 2) * w * 0.07 + math.sin(a * 5 + 1) * w * 0.025 : 0.0;
    final stretch = lit ? (math.sin(a * 3) * 0.5 + 0.5) * 0.06 : 0.0;

    canvas.save();
    canvas.translate(w / 2, size.height);
    canvas.scale(scale);
    canvas.translate(-w / 2, -size.height);

    final rect = Offset.zero & size;
    if (lit) {
      canvas.drawCircle(
        Offset(w / 2, size.height * 0.62),
        w * 0.55,
        Paint()
          ..color = const Color(0xffff7a00).withValues(alpha: 0.30 + 0.08 * math.sin(a * 4))
          ..maskFilter = MaskFilter.blur(BlurStyle.normal, w * 0.25),
      );
    }
    final outer = _flame(size, sway, stretch);
    canvas.drawPath(
      outer,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: lit
              ? const [Color(0xffff3d00), Color(0xffff6d00), Color(0xffffab00)]
              : const [Color(0xff9e9e9e), Color(0xff8a8a8a), Color(0xffb0b0b0)],
        ).createShader(rect),
    );

    // Núcleo más claro, anclado abajo.
    canvas.save();
    canvas.translate(w / 2, size.height);
    canvas.scale(0.56, 0.58);
    canvas.translate(-w / 2, -size.height);
    canvas.drawPath(
      _flame(size, -sway * 0.6, stretch * 1.4),
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: lit ? const [Color(0xffffd54f), Color(0xfffff8e1)] : const [Color(0xffd6d6d6), Color(0xffeeeeee)],
        ).createShader(rect),
    );
    canvas.restore();
    canvas.restore();
  }

  @override
  bool shouldRepaint(_FlamePainter old) => old.scale != scale || old.lit != lit;
}
