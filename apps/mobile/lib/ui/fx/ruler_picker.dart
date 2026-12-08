import 'package:flutter/physics.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import 'brand_fx.dart';

/// Regla horizontal para elegir un número con el pulgar (peso): se arrastra, sigue de largo con
/// inercia y se asienta con resorte en el paso más cercano. Vibra en cada medio y en cada entero.
class RulerPicker extends StatefulWidget {
  const RulerPicker({
    super.key,
    required this.value,
    required this.onChanged,
    this.min = 30,
    this.max = 200,
    this.step = 0.1,
    this.spacing = 10,
    this.height = 74,
    this.active = true,
    this.semanticLabel = 'Peso',
  });

  final double value;
  final ValueChanged<double> onChanged;
  final double min;
  final double max;
  final double step;

  /// Píxeles entre dos marcas.
  final double spacing;
  final double height;

  /// Apagada (gris) mientras el valor es solo una sugerencia.
  final bool active;
  final String semanticLabel;

  @override
  State<RulerPicker> createState() => _RulerPickerState();
}

class _RulerPickerState extends State<RulerPicker> with SingleTickerProviderStateMixin {
  late final _c = AnimationController.unbounded(vsync: this, value: widget.value)..addListener(_emit);
  double _lastHalf = double.nan;

  /// La regla se mueve sola hacia un valor que llegó de afuera: no lo reescribe ni vibra.
  bool _following = false;

  @override
  void didUpdateWidget(RulerPicker old) {
    super.didUpdateWidget(old);
    // El valor cambió desde afuera (se escribió): la regla va hasta él.
    if (!_dragging && (widget.value - _snap(_c.value)).abs() > widget.step / 2) {
      _following = true;
      _c.animateWith(
        SpringSimulation(
          const SpringDescription(mass: 1, stiffness: 180, damping: 22),
          _c.value,
          widget.value.clamp(widget.min, widget.max),
          0,
        ),
      );
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  double _snap(double v) => ((v / widget.step).round() * widget.step).clamp(widget.min, widget.max);

  bool _dragging = false;

  void _emit() {
    final v = _snap(_c.value);
    if (_following) {
      _lastHalf = (v * 2).floorToDouble();
      return;
    }
    final half = (v * 2).floorToDouble();
    if (_lastHalf.isFinite && half != _lastHalf) {
      (v % 1 == 0) ? HapticFeedback.lightImpact() : HapticFeedback.selectionClick();
    }
    _lastHalf = half;
    if ((v - widget.value).abs() > 1e-6) widget.onChanged(double.parse(v.toStringAsFixed(1)));
  }

  void _settle(double velocity) {
    // Inercia (unidades por segundo) y luego resorte al paso más cercano.
    final friction = FrictionSimulation(0.12, _c.value, velocity);
    final end = _snap(friction.finalX.clamp(widget.min, widget.max));
    _c.animateWith(SpringSimulation(const SpringDescription(mass: 1, stiffness: 120, damping: 20), _c.value, end, velocity));
  }

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    final unitsPerPx = widget.step / widget.spacing;
    return Semantics(
      label: widget.semanticLabel,
      value: widget.value.toStringAsFixed(1),
      increasedValue: (widget.value + widget.step).toStringAsFixed(1),
      decreasedValue: (widget.value - widget.step).toStringAsFixed(1),
      onIncrease: () {
        _following = false;
        _c.value = _snap(widget.value + widget.step);
      },
      onDecrease: () {
        _following = false;
        _c.value = _snap(widget.value - widget.step);
      },
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onHorizontalDragDown: (_) {
          _c.stop();
          _following = false;
          _dragging = true;
        },
        onHorizontalDragCancel: () => _dragging = false,
        onHorizontalDragUpdate: (d) => _c.value = (_c.value - d.delta.dx * unitsPerPx).clamp(widget.min, widget.max),
        onHorizontalDragEnd: (d) {
          _dragging = false;
          _settle(-(d.primaryVelocity ?? 0) * unitsPerPx);
        },
        child: ShaderMask(
          blendMode: BlendMode.dstIn,
          shaderCallback: (r) => const LinearGradient(
            colors: [Color(0x00000000), Color(0xff000000), Color(0xff000000), Color(0x00000000)],
            stops: [0, 0.22, 0.78, 1],
          ).createShader(r),
          child: AnimatedBuilder(
            animation: _c,
            builder: (context, _) => CustomPaint(
              size: Size(double.infinity, widget.height),
              painter: _RulerPainter(
                value: _c.value,
                step: widget.step,
                spacing: widget.spacing,
                min: widget.min,
                max: widget.max,
                tick: g.mutedForeground.withValues(alpha: widget.active ? 0.55 : 0.3),
                label: g.mutedForeground,
                needle: widget.active ? b.heroGradient.colors : [g.mutedForeground, g.mutedForeground],
                font: DefaultTextStyle.of(context).style.fontFamily,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _RulerPainter extends CustomPainter {
  _RulerPainter({
    required this.value,
    required this.step,
    required this.spacing,
    required this.min,
    required this.max,
    required this.tick,
    required this.label,
    required this.needle,
    required this.font,
  });

  final double value, step, spacing, min, max;
  final Color tick, label;
  final List<Color> needle;
  final String? font;

  @override
  void paint(Canvas canvas, Size size) {
    final cx = size.width / 2;
    final visible = (size.width / spacing / 2).ceil() + 2;
    final center = (value / step).round();
    final shift = (value / step - center) * spacing;
    final p = Paint()
      ..strokeCap = StrokeCap.round
      ..color = tick;
    for (var k = -visible; k <= visible; k++) {
      final i = center + k;
      final v = i * step;
      if (v < min - 1e-9 || v > max + 1e-9) continue;
      final x = cx + k * spacing - shift;
      final whole = (i % 10) == 0;
      final half = (i % 5) == 0;
      final h = whole ? 30.0 : (half ? 20.0 : 12.0);
      p.strokeWidth = whole ? 2.4 : 1.6;
      canvas.drawLine(Offset(x, 6), Offset(x, 6 + h), p);
      if (whole) {
        final tp = TextPainter(
          text: TextSpan(
            text: v.round().toString(),
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: label, fontFamily: font),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        tp.paint(canvas, Offset(x - tp.width / 2, 6 + h + 6));
      }
    }
    // La aguja del centro.
    final r = RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(cx, 22), width: 5, height: 44), const Radius.circular(3));
    canvas.drawRRect(
      r,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: needle,
        ).createShader(r.outerRect),
    );
  }

  @override
  bool shouldRepaint(_RulerPainter o) => o.value != value || o.tick != tick || o.needle != needle;
}
