import 'package:material_ui/material_ui.dart';

import '../../core/brand/rutina_club_marca.dart';
import 'rc_logotipo.dart';

/// Versiones de color del logo (docs/MARCA.md): la R y el nombre, y el check.
enum RcInk {
  /// Sobre fondo claro: R grafito, check naranja.
  light(RcColor.grafito, RcColor.naranja),

  /// Sobre fondo oscuro: R blanca, check naranja claro.
  dark(RcColor.blanco, RcColor.naranjaClaro),

  /// Sobre el naranja de marca: R grafito, check blanco.
  onOrange(RcColor.grafito, RcColor.blanco),

  /// Una tinta, en negativo (sobre el color de un gym o una foto con capa).
  white(RcColor.blanco, RcColor.blanco);

  const RcInk(this.r, this.check);
  final Color r;
  final Color check;

  /// La de claro u oscuro según el tema.
  static RcInk of(BuildContext context) => Theme.of(context).brightness == Brightness.dark ? dark : light;
}

/// El símbolo: la R cuyo pie es un check. [width] es el ancho de la tinta; a 24 px o menos usa
/// el dibujo chico (trazo más grueso y esquinas rectas), como pide el manual.
class RcSymbol extends StatelessWidget {
  const RcSymbol({super.key, required this.width, this.ink = RcInk.light});

  final double width;
  final RcInk ink;

  /// Alto de la tinta / ancho (caja 41,5 × 40,5 en la grilla de 48).
  static const double aspect = 40.5 / 41.5;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size(width, width * aspect),
    painter: _SymbolPainter(ink, small: width <= 24),
  );
}

class _SymbolPainter extends CustomPainter {
  _SymbolPainter(this.ink, {required this.small});
  final RcInk ink;
  final bool small;

  @override
  void paint(Canvas canvas, Size size) {
    if (small) {
      // Grilla de 16 × 16, extremos rectos.
      final k = size.width / 16;
      canvas.translate(0, (size.height - 16 * k) / 2);
      canvas.scale(k);
      final r = Path()
        ..moveTo(3, 15)
        ..lineTo(3, 2)
        ..lineTo(6, 2)
        ..arcToPoint(const Offset(6, 8), radius: const Radius.circular(3))
        ..lineTo(3, 8);
      final check = Path()
        ..moveTo(5.5, 8)
        ..lineTo(8, 12.5)
        ..lineTo(14, 2.5);
      Paint stroke(Color c, double w) => Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = w
        ..strokeCap = StrokeCap.butt
        ..strokeJoin = StrokeJoin.miter
        ..color = c;
      canvas.drawPath(r, stroke(ink.r, 2));
      canvas.drawPath(check, stroke(ink.check, 2.2));
      return;
    }
    // Grilla de 48: la tinta (con el trazo) va de (5,25; 4,25) a (46,75; 44,75).
    final k = size.width / 41.5;
    canvas.scale(k);
    canvas.translate(-5.25, -4.25);
    final r = Path()
      ..moveTo(9, 41)
      ..lineTo(9, 8)
      ..lineTo(18.5, 8)
      ..arcToPoint(const Offset(18.5, 24), radius: const Radius.circular(8))
      ..lineTo(9, 24);
    final check = Path()
      ..moveTo(17, 24.5)
      ..lineTo(23.5, 37.5)
      ..lineTo(43, 8.5);
    Paint stroke(Color c) => Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 7.5
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..color = c;
    canvas.drawPath(r, stroke(ink.r));
    canvas.drawPath(check, stroke(ink.check));
  }

  @override
  bool shouldRepaint(_SymbolPainter old) => old.ink != ink || old.small != small;
}

/// «Rutina Club» a trazos, con [capHeight] de alto de mayúsculas.
class RcWordmark extends StatelessWidget {
  const RcWordmark({super.key, required this.capHeight, this.color = RcColor.grafito});

  final double capHeight;
  final Color color;

  static Size sizeFor(double capHeight) {
    final k = capHeight / RcLogotipo.capHeight;
    return Size((RcLogotipo.inkRight - RcLogotipo.inkLeft) * k, (RcLogotipo.inkBottom - RcLogotipo.inkTop) * k);
  }

  @override
  Widget build(BuildContext context) => CustomPaint(size: sizeFor(capHeight), painter: _WordmarkPainter(color));
}

class _WordmarkPainter extends CustomPainter {
  _WordmarkPainter(this.color);
  final Color color;

  static final Path _path = _parse(RcLogotipo.d);

  /// Lee el trazo del logotipo (solo comandos absolutos M, H, V, L, Q y Z).
  static Path _parse(String d) {
    final path = Path();
    final tokens = RegExp(r'[MHVLQZ]|-?\d+(?:\.\d+)?').allMatches(d).map((m) => m.group(0)!).toList();
    var i = 0;
    var cmd = 'M';
    var x = 0.0;
    var y = 0.0;
    double next() => double.parse(tokens[i++]);
    while (i < tokens.length) {
      final t = tokens[i];
      if (RegExp(r'^[A-Z]$').hasMatch(t)) {
        cmd = t;
        i++;
        if (cmd == 'Z') {
          path.close();
          continue;
        }
      }
      switch (cmd) {
        case 'M':
          x = next();
          y = next();
          path.moveTo(x, y);
          cmd = 'L';
        case 'L':
          x = next();
          y = next();
          path.lineTo(x, y);
        case 'H':
          x = next();
          path.lineTo(x, y);
        case 'V':
          y = next();
          path.lineTo(x, y);
        case 'Q':
          final cx = next();
          final cy = next();
          x = next();
          y = next();
          path.quadraticBezierTo(cx, cy, x, y);
        default:
          i++;
      }
    }
    return path;
  }

  @override
  void paint(Canvas canvas, Size size) {
    final k = size.height / (RcLogotipo.inkBottom - RcLogotipo.inkTop);
    canvas.scale(k);
    canvas.translate(-RcLogotipo.inkLeft, -RcLogotipo.inkTop);
    canvas.drawPath(_path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_WordmarkPainter old) => old.color != color;
}

/// El logo completo. Horizontal: símbolo a 1,3 mayúsculas, separado 0,36. Vertical: símbolo a
/// 2,4 mayúsculas, separado 0,5. Para TalkBack es una imagen llamada «Rutina Club».
class RcLogo extends StatelessWidget {
  const RcLogo({super.key, required this.capHeight, this.ink = RcInk.light, this.vertical = false, this.label});

  final double capHeight;
  final RcInk ink;
  final bool vertical;

  /// Lo que lee TalkBack (por omisión, «Rutina Club»).
  final String? label;

  @override
  Widget build(BuildContext context) {
    final symbolHeight = capHeight * (vertical ? 2.4 : 1.3);
    final symbol = RcSymbol(width: symbolHeight / RcSymbol.aspect, ink: ink);
    final word = RcWordmark(capHeight: capHeight, color: ink.r);
    final gap = capHeight * (vertical ? 0.5 : 0.36);
    return Semantics(
      label: label ?? 'Rutina Club',
      image: true,
      excludeSemantics: true,
      child: vertical
          ? Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                symbol,
                SizedBox(height: gap),
                word,
              ],
            )
          : Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                symbol,
                SizedBox(width: gap),
                // El nombre baja hasta que el centro de sus mayúsculas quede en el del símbolo.
                Padding(
                  padding: EdgeInsets.only(
                    top:
                        symbolHeight / 2 -
                        (-RcLogotipo.inkTop - RcLogotipo.capHeight / 2) * capHeight / RcLogotipo.capHeight,
                  ),
                  child: word,
                ),
              ],
            ),
    );
  }
}
