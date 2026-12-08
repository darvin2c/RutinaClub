import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import 'motion.dart';

/// Texto cuyos dígitos ruedan como un odómetro al aparecer y al cambiar.
///
/// Los caracteres que no son dígitos (comas, unidades, "/") quedan fijos. Para lectores de
/// pantalla y pruebas se expone el texto completo como etiqueta semántica.
class RollingNumber extends StatelessWidget {
  const RollingNumber(this.text, {super.key, required this.style, this.fromZero = true, this.duration});

  final String text;
  final TextStyle style;

  /// En la primera aparición los dígitos ruedan desde 0.
  final bool fromZero;
  final Duration? duration;

  @override
  Widget build(BuildContext context) {
    final s = DefaultTextStyle.of(context).style.merge(style).copyWith(
      fontFeatures: const [ui.FontFeature.tabularFigures()],
      height: 1.0,
    );
    final reduced = Motion.reduced(context);
    final chars = text.characters.toList();
    final painter = TextPainter(
      text: TextSpan(text: '0', style: s),
      textDirection: TextDirection.ltr,
      textScaler: MediaQuery.textScalerOf(context),
    )..layout();
    final digitSize = painter.size;
    painter.dispose();
    var digitsFromRight = 0;
    final children = <Widget>[];
    for (var i = chars.length - 1; i >= 0; i--) {
      final ch = chars[i];
      final d = int.tryParse(ch);
      if (d == null) {
        children.add(Text(ch, style: s));
      } else {
        children.add(
          _Digit(
            key: ValueKey('d$digitsFromRight'),
            digit: d,
            style: s,
            size: digitSize,
            fromZero: fromZero && !reduced,
            animate: !reduced,
            duration: duration ?? Duration(milliseconds: 900 + digitsFromRight * 120),
          ),
        );
        digitsFromRight++;
      }
    }
    return Semantics(
      label: text,
      excludeSemantics: true,
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: children.reversed.toList(),
        ),
      ),
    );
  }
}

class _Digit extends StatelessWidget {
  const _Digit({
    super.key,
    required this.digit,
    required this.style,
    required this.size,
    required this.fromZero,
    required this.animate,
    required this.duration,
  });

  final int digit;
  final TextStyle style;
  final Size size;
  final bool fromZero;
  final bool animate;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    final h = size.height;
    Widget column(double v) => SizedBox(
          width: size.width,
          height: h,
          child: ClipRect(
            child: OverflowBox(
              alignment: Alignment.topCenter,
              minHeight: h * 10,
              maxHeight: h * 10,
              child: Transform.translate(
                offset: Offset(0, -v * h),
                child: Column(
                  children: [for (var n = 0; n < 10; n++) SizedBox(height: h, child: Center(child: Text('$n', style: style)))],
                ),
              ),
            ),
          ),
        );
    if (!animate) return column(digit.toDouble());
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: fromZero ? 0 : digit.toDouble(), end: digit.toDouble()),
      duration: duration,
      curve: const SpringCurve(Motion.gentle, 1.4),
      builder: (context, v, _) => column(v.clamp(-0.4, 9.4)),
    );
  }
}
