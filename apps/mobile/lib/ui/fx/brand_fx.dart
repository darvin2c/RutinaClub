import 'dart:math' as math;
import 'dart:ui' as ui;
import 'dart:ui' show ImageFilter, PointMode;

import 'package:material_ui/material_ui.dart';

import '../../core/brand/rutina_club_marca.dart';
import '../../core/theme/app_theme.dart';

/// Tonos derivados de la marca: degradados ricos en vez de planos.
extension BrandFx on BrandColors {
  Color _shift(double hue, {double light = 0, double sat = 0}) {
    final h = HSLColor.fromColor(fill);
    return h
        .withHue((h.hue + hue) % 360)
        .withLightness((h.lightness + light).clamp(0.04, 0.96))
        .withSaturation((h.saturation + sat).clamp(0.0, 1.0))
        .toColor();
  }

  /// El color lleva letra oscura (grafito) y no blanca: solo un color claro, donde el blanco no llega
  /// a 3:1 (un amarillo, un celeste). El naranja de Rutina Club y el de fábrica llevan blanco. La paleta
  /// lo decide (`fillForeground`).
  bool get darkInk => fillForeground.computeLuminance() < 0.2;

  /// Un tono de la malla o del degradado bajo la letra del color. Bajo grafito, si quedó más oscuro de lo
  /// que esa letra aguanta (4,5:1), se aclara hasta que la sostenga. Bajo blanco, si quedó más claro de
  /// lo que el blanco en negrita aguanta (3:1), se oscurece hasta llegar.
  Color _underInk(Color tone) {
    if (darkInk) {
      for (var i = 0; i <= 20; i++) {
        final c = Color.lerp(tone, Colors.white, i * 0.05)!;
        if (_contrast(c, fillForeground) >= 4.5) return c;
      }
      return Colors.white;
    }
    for (var i = 0; i <= 40; i++) {
      final c = Color.lerp(tone, Colors.black, i * 0.02)!;
      if (_contrast(c, Colors.white) >= 3) return c;
    }
    return Colors.black;
  }

  static double _contrast(Color a, Color b) {
    final x = a.computeLuminance();
    final y = b.computeLuminance();
    return (math.max(x, y) + 0.05) / (math.min(x, y) + 0.05);
  }

  // Rutina Club lleva letra blanca sobre su naranja, que da 3,1:1: ningún tono de su malla puede ser
  // más claro que el naranja. Los suyos van hacia el rojo y más profundo (sin el amarillo, que bajaría
  // del 3:1). Un gym con letra grafito (un color claro) no oscurece: su tono profundo es el mismo color.

  // Los tonos de un gym o un profesional se quedan en su mismo color: solo más claro o más profundo
  // (girar el tono llevaba el naranja a mostaza y marrón, y el rosa a frambuesa).

  /// Tono vecino más claro (arriba a la izquierda de los degradados).
  Color get lightTone => platform ? fill : _underInk(_shift(-3, light: 0.07));

  /// Tono vecino más profundo (abajo a la derecha).
  Color get deepTone => platform
      ? const Color(0xffe8430f)
      : darkInk
      ? fill
      : _underInk(_shift(3, light: -0.09));

  /// Un acento complementario sutil para la malla (en Rutina Club, un naranja rojizo).
  Color get accentTone => platform ? const Color(0xffe0360b) : _underInk(_shift(-6, light: -0.04, sat: 0.04));

  /// La letra de la malla tiene margen sobre el color (4,5:1): admite transparencias, el brillo blanco
  /// y chips aclarados. El naranja de Rutina Club y el de fábrica dan 3,1:1 con blanco: sin margen.
  bool get inkHasMargin => _contrast(fill, onMesh) >= 4.5;

  /// El brillo blanco de la malla aclara el color: bajo letra grafito ayuda, y bajo blanca solo si hay margen.
  bool get shineUnderInk => darkInk || inkHasMargin;

  /// La letra de la malla un poco apagada, si hay margen; si no, a pleno (apagada bajaría del 3:1).
  Color meshInk(double alpha) => inkHasMargin ? onMesh.withValues(alpha: alpha) : onMesh;

  /// El fondo de un chip sobre la malla: un velo de la letra si hay margen; si no, un velo oscuro bajo
  /// letra blanca (aclarar el naranja la dejaría bajo 3:1) o claro bajo grafito.
  Color meshChip(double alpha) => inkHasMargin || darkInk
      ? onMesh.withValues(alpha: alpha)
      : Colors.black.withValues(alpha: alpha * 0.7);

  /// Lo que se escribe sobre la malla o el degradado: la letra del color (blanca en Rutina Club, en el
  /// naranja de fábrica y en todo color fuerte; grafito en un color claro).
  Color get onMesh => darkInk ? fillForeground : Colors.white;

  /// Rutina Club va en bloques planos (sin degradados ni naranjas con brillo).
  LinearGradient get heroGradient => platform
      ? LinearGradient(colors: [fill, fill])
      : LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [fill, lightTone],
        );

  /// Colores del anillo: de claro a la marca y un poco más allá.
  List<Color> get ringColors =>
      platform ? [RcColor.amarillo, fill, fill] : [_shift(-4, light: 0.12), fill, _shift(4, light: -0.06)];

  /// Sombra de color: la marca, no gris (en Rutina Club, una sombra neutra: sin brillo).
  Color get glow =>
      platform ? Colors.black.withValues(alpha: dark ? 0.4 : 0.16) : fill.withValues(alpha: dark ? 0.45 : 0.32);

  /// Lo que se levanta un poco (pastillas, botones redondos, el día de hoy): una sombra neutra y
  /// pegada, nunca de color ni corrida hacia abajo. En oscuro, nada.
  List<BoxShadow> get lift => dark
      ? const []
      : const [
          BoxShadow(color: Color(0x14000000), blurRadius: 3, offset: Offset(0, 1)),
          BoxShadow(color: Color(0x0a000000), blurRadius: 10, offset: Offset(0, 2)),
        ];

  /// Elevación de superficies en claro: neutra y pegada (nada de una sombra de color corrida
  /// debajo); en oscuro no hay sombra, va el borde con luz.
  List<BoxShadow> get softShadow => dark
      ? const []
      : const [
          BoxShadow(color: Color(0x0d000000), blurRadius: 2, offset: Offset(0, 1)),
          BoxShadow(color: Color(0x0a000000), blurRadius: 14, offset: Offset(0, 3)),
        ];
}

/// Fondo del lienzo: un halo de la marca arriba que se desplaza con el scroll.
class BrandBackdrop extends StatelessWidget {
  const BrandBackdrop({super.key, this.scroll, required this.child});

  final ScrollController? scroll;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final halo = CustomPaint(painter: _HaloPainter(b.fill, b.accentTone, b.dark), size: Size.infinite);
    return Stack(
      children: [
        Positioned.fill(child: ColoredBox(color: b.grays.canvas)),
        Positioned(
          left: 0,
          right: 0,
          top: 0,
          height: 520,
          child: scroll == null
              ? halo
              : AnimatedBuilder(
                  animation: scroll!,
                  builder: (context, child) {
                    final o = scroll!.hasClients ? scroll!.offset : 0.0;
                    return Transform.translate(offset: Offset(0, -o * 0.45), child: child);
                  },
                  child: halo,
                ),
        ),
        Positioned.fill(child: child),
      ],
    );
  }
}

class _HaloPainter extends CustomPainter {
  _HaloPainter(this.color, this.accent, this.dark);
  final Color color;
  final Color accent;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    // En oscuro, un naranja con poca opacidad sobre negro se ve marrón: el halo es apenas un reflejo.
    final a = dark ? 0.12 : 0.20;
    void blob(Offset c, double r, Color col, double alpha) {
      canvas.drawCircle(
        c,
        r,
        Paint()
          ..shader = RadialGradient(
            colors: [
              col.withValues(alpha: alpha),
              col.withValues(alpha: 0),
            ],
          ).createShader(Rect.fromCircle(center: c, radius: r)),
      );
    }

    blob(Offset(size.width * 0.15, -40), size.width * 0.95, color, a);
    blob(Offset(size.width * 0.95, 60), size.width * 0.7, accent, a * 0.7);
  }

  @override
  bool shouldRepaint(_HaloPainter old) => old.color != color || old.dark != dark;
}

/// Grano sutil sobre degradados (puntos fijos, sin imágenes).
class GrainPainter extends CustomPainter {
  GrainPainter({this.opacity = 0.07});
  final double opacity;

  /// Lado del mosaico en puntos lógicos y resolución con la que se dibuja (nítido hasta 3x).
  static const double _tile = 128;
  static const double _res = 3;
  static final Map<double, ui.Image> _tiles = {};

  /// El grano se dibuja una sola vez en una imagen y se repite: miles de puntos por cuadro
  /// costaban más que toda la malla en la GPU.
  static ui.Image _tileFor(double opacity) => _tiles[opacity] ??= () {
    final r = math.Random(7);
    final rec = ui.PictureRecorder();
    final c = Canvas(rec)..scale(_res);
    final light = Paint()
      ..color = Colors.white.withValues(alpha: opacity)
      ..strokeWidth = 1.1
      ..strokeCap = StrokeCap.round;
    final dark = Paint()
      ..color = Colors.black.withValues(alpha: opacity)
      ..strokeWidth = 1.1
      ..strokeCap = StrokeCap.round;
    // Misma densidad de antes: 2200 puntos por cada 360 × 300.
    final n = (2200 * _tile * _tile / (360 * 300)).round();
    final a = <Offset>[], d = <Offset>[];
    for (var i = 0; i < n; i++) {
      (i.isEven ? a : d).add(Offset(r.nextDouble() * _tile, r.nextDouble() * _tile));
    }
    c.drawPoints(PointMode.points, a, light);
    c.drawPoints(PointMode.points, d, dark);
    final px = (_tile * _res).round();
    return rec.endRecording().toImageSync(px, px);
  }();

  @override
  void paint(Canvas canvas, Size size) {
    final m = Matrix4.diagonal3Values(1 / _res, 1 / _res, 1).storage;
    canvas.drawRect(
      Offset.zero & size,
      Paint()..shader = ImageShader(_tileFor(opacity), TileMode.repeated, TileMode.repeated, m),
    );
  }

  @override
  bool shouldRepaint(GrainPainter old) => old.opacity != opacity;
}

/// Superficie de la app: tarjeta con sombra de color en claro y borde con luz en oscuro.
class Surface extends StatelessWidget {
  const Surface({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(18),
    this.radius = 28,
    this.color,
  });

  final Widget child;
  final EdgeInsets padding;
  final double radius;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: color ?? g.card,
        borderRadius: BorderRadius.circular(radius),
        boxShadow: b.softShadow,
        border: Border.all(color: b.dark ? Colors.white.withValues(alpha: 0.06) : g.border.withValues(alpha: 0.6)),
        gradient: b.dark
            ? LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [Color.lerp(g.card, Colors.white, 0.035)!, g.card],
              )
            : null,
      ),
      child: Padding(padding: padding, child: child),
    );
  }
}

/// Desvanece el borde inferior de un contenido desplazable (alto de la barra de gestos + [extra]),
/// para que nada se vea cortado en seco ni tachado por la barra del sistema.
class BottomFade extends StatelessWidget {
  const BottomFade({super.key, required this.child, this.extra = 28});
  final Widget child;
  final double extra;

  @override
  Widget build(BuildContext context) {
    final fade = MediaQuery.viewPaddingOf(context).bottom + extra;
    return ShaderMask(
      blendMode: BlendMode.dstIn,
      shaderCallback: (r) {
        final from = r.height <= 0 ? 1.0 : (1 - fade / r.height).clamp(0.0, 1.0);
        return LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: const [Color(0xff000000), Color(0xff000000), Color(0x00000000)],
          stops: [0, from, 1],
        ).createShader(r);
      },
      child: child,
    );
  }
}

/// Franja bajo la barra de estado del sistema: invisible arriba del todo y, en cuanto el contenido
/// se desplaza por debajo, aparece un vidrio desenfocado con el tono del fondo que se funde hacia
/// abajo. Así la hora y los íconos del sistema nunca quedan encima de un título.
class StatusBarVeil extends StatelessWidget {
  const StatusBarVeil({super.key, required this.scroll, this.fade = 22});

  final ScrollController scroll;

  /// Alto del degradado debajo de la barra de estado.
  final double fade;

  @override
  Widget build(BuildContext context) {
    final top = math.max(MediaQuery.paddingOf(context).top, MediaQuery.viewPaddingOf(context).top);
    final canvas = BrandColors.read(context).grays.canvas;
    return Positioned(
      left: 0,
      right: 0,
      top: 0,
      height: top + fade,
      child: IgnorePointer(
        // La intensidad sigue al desplazamiento: crece el desenfoque y el tinte.
        child: ListenableBuilder(
          listenable: scroll,
          builder: (context, _) {
            final offset = scroll.hasClients ? scroll.positions.first.pixels : 0.0;
            final t = (offset / 28).clamp(0.0, 1.0);
            if (t == 0) return const SizedBox.shrink();
            final tint = canvas.withValues(alpha: 0.78 * t);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  height: top,
                  child: ClipRect(
                    child: BackdropFilter(
                      filter: ImageFilter.blur(sigmaX: 18 * t, sigmaY: 18 * t),
                      child: ColoredBox(color: tint),
                    ),
                  ),
                ),
                Expanded(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [tint, canvas.withValues(alpha: 0)],
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
