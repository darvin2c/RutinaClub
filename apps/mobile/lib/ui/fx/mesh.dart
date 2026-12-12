import 'dart:math' as math;

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import 'brand_fx.dart';
import 'motion.dart';

/// Malla de color viva generada desde la marca: manchas que derivan despacio, luz y grano.
class BrandMesh extends StatefulWidget {
  const BrandMesh({super.key, this.child, this.speed = 1, this.parallax});

  final Widget? child;
  final double speed;

  /// Desplazamiento vertical extra de la malla (parallax con el scroll).
  final ValueListenable<double>? parallax;

  @override
  State<BrandMesh> createState() => _BrandMeshState();
}

class _BrandMeshState extends State<BrandMesh> with SingleTickerProviderStateMixin {
  late final AnimationController _t = AnimationController(vsync: this, duration: const Duration(seconds: 14));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _t.stop();
    } else if (!_t.isAnimating) {
      _t.repeat();
    }
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final repaint = widget.parallax == null ? _t : Listenable.merge([_t, widget.parallax!]);
    // Recorta: las manchas de color no deben salirse de su caja.
    return RepaintBoundary(
      child: ClipRect(
        child: CustomPaint(
          painter: _MeshPainter(
            t: _t,
            repaint: repaint,
            parallax: widget.parallax,
            base: b.fill,
            light: b.lightTone,
            deep: b.deepTone,
            accent: b.accentTone,
            // El amarillo de Rutina Club es un toque, no una mancha.
            accentAlpha: b.platform ? 0.3 : 0.55,
            shine: b.shineUnderInk,
          ),
          // El grano y el contenido en su propia capa: la malla se mueve en cada cuadro y no
          // tiene por qué volver a grabar textos y botones.
          child: RepaintBoundary(
            child: CustomPaint(foregroundPainter: GrainPainter(opacity: 0.06), child: widget.child),
          ),
        ),
      ),
    );
  }
}

class _MeshPainter extends CustomPainter {
  _MeshPainter({
    required this.t,
    required Listenable repaint,
    required this.parallax,
    required this.base,
    required this.light,
    required this.deep,
    required this.accent,
    required this.accentAlpha,
    required this.shine,
  }) : super(repaint: repaint);

  final Animation<double> t;
  final ValueListenable<double>? parallax;
  final Color base;
  final Color light;
  final Color deep;
  final Color accent;
  final double accentAlpha;

  /// El brillo blanco de arriba: solo si la letra sobre la malla lo aguanta (ver `shineUnderInk`).
  final bool shine;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    canvas.drawRect(
      rect,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [light, base, deep],
          stops: const [0, 0.5, 1],
        ).createShader(rect),
    );
    final p = (parallax?.value ?? 0) * 0.35;
    final a = t.value * 2 * math.pi;
    final w = size.width;
    final h = size.height;
    void blob(double cx, double cy, double r, Color c, double alpha) {
      final center = Offset(cx * w, cy * h + p);
      canvas.drawCircle(
        center,
        r * w,
        Paint()
          ..shader = RadialGradient(
            colors: [
              c.withValues(alpha: alpha),
              c.withValues(alpha: 0),
            ],
          ).createShader(Rect.fromCircle(center: center, radius: r * w)),
      );
    }

    blob(0.15 + 0.12 * math.sin(a), 0.2 + 0.10 * math.cos(a * 1.3), 0.75, light, 0.85);
    blob(0.85 + 0.10 * math.cos(a * 0.8), 0.15 + 0.12 * math.sin(a * 1.1), 0.6, accent, accentAlpha);
    blob(0.70 + 0.14 * math.sin(a * 1.2 + 1), 0.95 + 0.08 * math.cos(a), 0.8, deep, 0.9);
    blob(0.30 + 0.10 * math.cos(a * 0.7 + 2), 0.75 + 0.10 * math.sin(a * 0.9), 0.45, base, 0.6);

    // Luz: un brillo diagonal arriba.
    if (shine) {
      canvas.drawRect(
        rect,
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.center,
            colors: [Colors.white.withValues(alpha: 0.16), Colors.white.withValues(alpha: 0)],
          ).createShader(rect),
      );
    }
  }

  @override
  bool shouldRepaint(_MeshPainter old) =>
      old.base != base || old.light != light || old.deep != deep || old.accent != accent || old.shine != shine;
}
