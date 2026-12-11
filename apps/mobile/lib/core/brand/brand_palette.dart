// Puerto a Dart de `brandPalette` (packages/shared/src/brand-color.ts, copia de sallca,
// ADR 0162). Mantener igual a la versión TS (que se aparta de sallca en la letra sobre el color): las pruebas comparan contra casos calculados
// con la versión TS (test/fixtures/brand_palette_cases.json, `node tool/gen_palette_fixture.mjs`).
import 'dart:math' as math;

typedef Rgb = (double, double, double);

const Rgb _white = (255, 255, 255);
const Rgb _black = (0, 0, 0);
const double _text = 4.5;

/// La letra sobre un relleno de color va en seminegrita (600) o más: le basta 3:1 (como
/// `ON_FILL_CONTRAST` en TS). Blanca primero; grafito solo si la blanca no llega.
const double onFillContrast = 3;
const double _whiteTextMaxDarken = 0.24;

/// La letra oscura sobre un color claro, donde el blanco no llega a 3:1: el grafito de la marca
/// (como `ON_COLOR_INK` en TS).
class OnColorInk {
  static const light = '#1d2026';
  static const dark = '#15171c';
}

/// Los grises de la app contra los que se mide el color (iguales para toda organización).
class AppSurfaces {
  static const lightForeground = '#181818';
  static const lightSecondary = '#ededed';
  static const darkBackground = '#111111';
  static const darkCard = '#1e1e1e';
  static const darkSecondary = '#303030';
}

final RegExp brandColorPattern = RegExp(r'^#[0-9a-f]{6}$');

/// Un color escrito a mano, como se guarda; null si no son seis cifras hexadecimales.
String? normalizeBrandColor(String value) {
  final text = value.trim().toLowerCase();
  final hex = text.startsWith('#') ? text : '#$text';
  return brandColorPattern.hasMatch(hex) ? hex : null;
}

Rgb _rgbOf(String hex) {
  final value = int.parse(hex.substring(1), radix: 16);
  return (((value >> 16) & 255).toDouble(), ((value >> 8) & 255).toDouble(), (value & 255).toDouble());
}

/// Math.round de JS: redondea .5 hacia +infinito.
double _jsRound(double v) => (v + 0.5).floorToDouble();

String _hexOf(Rgb c) {
  String ch(double v) => _jsRound(v).toInt().toRadixString(16).padLeft(2, '0');
  return '#${ch(c.$1)}${ch(c.$2)}${ch(c.$3)}';
}

double _channel(double c) {
  final v = c / 255;
  return v <= 0.04045 ? v / 12.92 : math.pow((v + 0.055) / 1.055, 2.4).toDouble();
}

double _luminance(Rgb c) => 0.2126 * _channel(c.$1) + 0.7152 * _channel(c.$2) + 0.0722 * _channel(c.$3);

double _contrastOf(Rgb a, Rgb b) {
  final x = _luminance(a);
  final y = _luminance(b);
  return (math.max(x, y) + 0.05) / (math.min(x, y) + 0.05);
}

/// Contraste entre dos colores (1 a 21).
double contrastRatio(String a, String b) => _contrastOf(_rgbOf(a), _rgbOf(b));

Rgb _mix(Rgb a, Rgb b, double amount) => (
      _jsRound(a.$1 + (b.$1 - a.$1) * amount),
      _jsRound(a.$2 + (b.$2 - a.$2) * amount),
      _jsRound(a.$3 + (b.$3 - a.$3) * amount),
    );

Rgb _shiftUntil(Rgb color, Rgb toward, Rgb against, double ratio) {
  if (_contrastOf(color, against) >= ratio) return color;
  for (var step = 1; step <= 100; step++) {
    final next = _mix(color, toward, step / 100);
    if (_contrastOf(next, against) >= ratio) return next;
  }
  return toward;
}

Rgb _tintUntil(Rgb base, Rgb background, double ratio) {
  for (var amount = 0.94; amount >= 0.3; amount -= 0.02) {
    final tint = _mix(base, background, amount);
    if (_contrastOf(tint, background) >= ratio) return tint;
  }
  return _mix(base, background, 0.3);
}

String _hoverOf(Rgb fill, String foreground) =>
    _hexOf(foreground == _hexOf(_white) ? _mix(fill, _black, 0.12) : _mix(fill, _white, 0.18));

class BrandTokens {
  const BrandTokens({
    required this.primary,
    required this.primaryForeground,
    required this.fill,
    required this.fillForeground,
    required this.fillHover,
    required this.soft,
    required this.softForeground,
    required this.agentSoft,
    required this.agentBorder,
  });

  /// Textos, enlaces, bordes y foco: legible sobre el fondo.
  final String primary;
  final String primaryForeground;

  /// Relleno de botones (con letra blanca siempre que se pueda).
  final String fill;
  final String fillForeground;
  final String fillHover;
  final String soft;
  final String softForeground;
  final String agentSoft;
  final String agentBorder;

  Map<String, String> toJson() => {
        'primary': primary,
        'primaryForeground': primaryForeground,
        'fill': fill,
        'fillForeground': fillForeground,
        'fillHover': fillHover,
        'soft': soft,
        'softForeground': softForeground,
        'agentSoft': agentSoft,
        'agentBorder': agentBorder,
      };
}

class BrandPalette {
  const BrandPalette({
    required this.light,
    required this.dark,
    required this.paper,
    required this.lightened,
    required this.nearWhite,
    required this.reddish,
  });

  final BrandTokens light;
  final BrandTokens dark;
  final String paper;
  final bool lightened;
  final bool nearWhite;
  final bool reddish;
}

({double hue, double saturation}) _hueAndSaturation(Rgb color) {
  final r = color.$1 / 255, g = color.$2 / 255, b = color.$3 / 255;
  final max = math.max(r, math.max(g, b));
  final min = math.min(r, math.min(g, b));
  final delta = max - min;
  if (delta == 0) return (hue: 0, saturation: 0);
  // `%` de JS conserva el signo: en Dart es `remainder`.
  var hue = max == r
      ? ((g - b) / delta).remainder(6)
      : max == g
          ? (b - r) / delta + 2
          : (r - g) / delta + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  final lightness = (max + min) / 2;
  return (hue: hue, saturation: delta / (1 - (2 * lightness - 1).abs()));
}

/// El relleno y su letra en seminegrita (igual que en TS): el color exacto si alguna letra llega a
/// 3:1 en él, blanca primero (el naranja de Rutina Club, 3,1:1), si no grafito ([dark]). Solo si
/// ninguna llega, se oscurece apenas para la blanca.
({Rgb fill, String text})? _fillWithText(Rgb base, Rgb dark) {
  if (_contrastOf(base, _white) >= onFillContrast) return (fill: base, text: _hexOf(_white));
  if (_contrastOf(base, dark) >= onFillContrast) return (fill: base, text: _hexOf(dark));
  for (var step = 1; step <= _whiteTextMaxDarken * 100; step++) {
    final darker = _mix(base, _black, step / 100);
    if (_contrastOf(darker, _white) >= onFillContrast) return (fill: darker, text: _hexOf(_white));
  }
  return null;
}

BrandTokens _lightTokens(Rgb base, bool nearWhite) {
  final primary = _shiftUntil(base, _black, _rgbOf(AppSurfaces.lightSecondary), _text);
  final chosen = nearWhite ? null : _fillWithText(base, _rgbOf(OnColorInk.light));
  final fill = chosen?.fill ?? primary;
  final fillForeground = chosen?.text ?? _hexOf(_white);
  final soft = _tintUntil(base, _white, 1.18);
  return BrandTokens(
    primary: _hexOf(primary),
    primaryForeground: _hexOf(_white),
    fill: _hexOf(fill),
    fillForeground: fillForeground,
    fillHover: _hoverOf(fill, fillForeground),
    soft: _hexOf(soft),
    softForeground: _hexOf(_shiftUntil(primary, _black, soft, _text)),
    agentSoft: _hexOf(_tintUntil(base, _white, 1.08)),
    agentBorder: _hexOf(_tintUntil(base, _white, 1.35)),
  );
}

BrandTokens _darkTokens(Rgb base) {
  final background = _rgbOf(AppSurfaces.darkBackground);
  final card = _rgbOf(AppSurfaces.darkCard);
  final primary = _shiftUntil(base, _white, _rgbOf(AppSurfaces.darkSecondary), _text);
  final onPrimary = _shiftUntil(_mix(primary, _black, 0.82), _black, primary, _text);
  final chosen = _contrastOf(base, background) >= 3 ? _fillWithText(base, _rgbOf(OnColorInk.dark)) : null;
  final usable = chosen != null && _contrastOf(chosen.fill, background) >= 3 ? chosen : null;
  final soft = _tintUntil(base, background, 1.4);
  final fill = usable?.fill ?? primary;
  final fillForeground = usable?.text ?? _hexOf(onPrimary);
  return BrandTokens(
    primary: _hexOf(primary),
    primaryForeground: _hexOf(onPrimary),
    fill: _hexOf(fill),
    fillForeground: fillForeground,
    fillHover: _hoverOf(fill, fillForeground),
    soft: _hexOf(soft),
    softForeground: _hexOf(_shiftUntil(primary, _white, soft, _text)),
    agentSoft: _hexOf(_tintUntil(base, card, 1.15)),
    agentBorder: _hexOf(_tintUntil(base, background, 1.6)),
  );
}

/// Todo lo que sale del color elegido (ya normalizado con [normalizeBrandColor]).
BrandPalette brandPalette(String hex) {
  final base = _rgbOf(hex);
  final nearWhite = _contrastOf(base, _white) < 1.25;
  final light = _lightTokens(base, nearWhite);
  final hs = _hueAndSaturation(base);
  return BrandPalette(
    light: light,
    dark: _darkTokens(base),
    paper: light.primary,
    lightened: !nearWhite && _contrastOf(base, _white) < onFillContrast,
    nearWhite: nearWhite,
    reddish: hs.saturation > 0.35 && (hs.hue >= 345 || hs.hue <= 15),
  );
}
