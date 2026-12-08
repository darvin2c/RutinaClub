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
    final s = DefaultTextStyle.of(context).style.merge(style).copyWith(fontFeatures: const [ui.FontFeature.tabularFigures()], height: 1.0);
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
        child: Row(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: children.reversed.toList()),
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
    // Cada cifra ocupa una celda más alta que la ventana: al rodar se ve la cifra que sale, un
    // hueco y la que entra, nunca dos cifras pegadas. Los bordes de la ventana se difuminan.
    final cell = h * 1.6;
    Widget column(double v) => SizedBox(
      width: size.width,
      height: h,
      child: ShaderMask(
        blendMode: BlendMode.dstIn,
        shaderCallback: (r) => const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0x00000000), Color(0xff000000), Color(0xff000000), Color(0x00000000)],
          stops: [0, 0.1, 0.9, 1],
        ).createShader(r),
        child: ClipRect(
          child: OverflowBox(
            alignment: Alignment.topCenter,
            minHeight: cell * 10,
            maxHeight: cell * 10,
            child: Transform.translate(
              offset: Offset(0, -v * cell - (cell - h) / 2),
              child: Column(
                children: [
                  for (var n = 0; n < 10; n++)
                    SizedBox(
                      height: cell,
                      child: Center(child: Text('$n', style: style)),
                    ),
                ],
              ),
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

/// Reloj que cuenta segundo a segundo (descanso): cada cifra vive en su propia ventana recortada
/// y solo la que cambia se mueve, un paso: la que sale se va y la nueva entra desde el otro lado,
/// sin rodar por las cifras intermedias ni encimarse con las vecinas.
///
/// Si el valor baja (cuenta regresiva) las cifras caen desde arriba; si sube (+15 s), suben.
class TickingNumber extends StatelessWidget {
  const TickingNumber(this.text, {super.key, required this.style, required this.descending});

  final String text;
  final TextStyle style;

  /// El último cambio fue hacia abajo (la cuenta bajó).
  final bool descending;

  @override
  Widget build(BuildContext context) {
    final s = DefaultTextStyle.of(context).style.merge(style).copyWith(fontFeatures: const [ui.FontFeature.tabularFigures()], height: 1.0);
    final painter = TextPainter(
      text: TextSpan(text: '0', style: s),
      textDirection: TextDirection.ltr,
      textScaler: MediaQuery.textScalerOf(context),
    )..layout();
    final size = painter.size;
    painter.dispose();
    final reduced = Motion.reduced(context);
    final chars = text.characters.toList();
    final children = <Widget>[];
    var fromRight = 0;
    for (var i = chars.length - 1; i >= 0; i--) {
      final d = int.tryParse(chars[i]);
      if (d == null) {
        children.add(Text(chars[i], style: s));
      } else {
        children.add(
          _TickDigit(key: ValueKey('t$fromRight'), digit: d, style: s, size: size, descending: descending, animate: !reduced),
        );
        fromRight++;
      }
    }
    return Semantics(
      label: text,
      excludeSemantics: true,
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: Row(mainAxisSize: MainAxisSize.min, children: children.reversed.toList()),
      ),
    );
  }
}

class _TickDigit extends StatefulWidget {
  const _TickDigit({
    super.key,
    required this.digit,
    required this.style,
    required this.size,
    required this.descending,
    required this.animate,
  });

  final int digit;
  final TextStyle style;
  final Size size;
  final bool descending;
  final bool animate;

  @override
  State<_TickDigit> createState() => _TickDigitState();
}

class _TickDigitState extends State<_TickDigit> with SingleTickerProviderStateMixin {
  late final AnimationController _t = AnimationController(vsync: this, duration: const Duration(milliseconds: 360), value: 1);
  late int _from = widget.digit;
  bool _down = true;

  @override
  void didUpdateWidget(_TickDigit old) {
    super.didUpdateWidget(old);
    if (old.digit == widget.digit) return;
    _from = old.digit;
    _down = widget.descending;
    if (widget.animate) {
      _t.forward(from: 0);
    } else {
      _t.value = 1;
    }
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final h = widget.size.height;
    Widget glyph(int n) => SizedBox(
      width: widget.size.width,
      height: h,
      child: Center(child: Text('$n', style: widget.style)),
    );
    return SizedBox.fromSize(
      size: widget.size,
      child: ClipRect(
        child: AnimatedBuilder(
          animation: _t,
          builder: (context, _) {
            final v = Curves.easeOutCubic.transform(_t.value);
            if (v >= 1) return glyph(widget.digit);
            // Cuenta regresiva: todo se mueve hacia abajo (la nueva entra por arriba).
            final dir = _down ? 1.0 : -1.0;
            return Stack(
              children: [
                Transform.translate(
                  offset: Offset(0, dir * v * h * 0.9),
                  child: Opacity(opacity: (1 - v * 1.4).clamp(0.0, 1.0), child: glyph(_from)),
                ),
                Transform.translate(
                  offset: Offset(0, -dir * (1 - v) * h * 0.9),
                  child: Opacity(opacity: v.clamp(0.0, 1.0), child: glyph(widget.digit)),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
