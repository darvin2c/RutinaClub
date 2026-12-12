import 'package:material_ui/material_ui.dart';

import '../../models/org.dart';
import '../brand/brand_palette.dart';
import '../brand/rutina_club_marca.dart';

Color hexColor(String hex) => Color(int.parse('ff${hex.substring(1)}', radix: 16));

/// Grises sin tono y estados fijos (docs/DESIGN.md): no siguen la marca.
class Grays {
  const Grays({
    required this.canvas,
    required this.card,
    required this.foreground,
    required this.secondary,
    required this.muted,
    required this.mutedForeground,
    required this.border,
    required this.input,
    required this.track,
  });

  final Color canvas;
  final Color card;
  final Color foreground;
  final Color secondary;
  final Color muted;
  final Color mutedForeground;
  final Color border;
  final Color input;
  final Color track;

  static Grays lerp(Grays a, Grays b, double t) => Grays(
    canvas: Color.lerp(a.canvas, b.canvas, t)!,
    card: Color.lerp(a.card, b.card, t)!,
    foreground: Color.lerp(a.foreground, b.foreground, t)!,
    secondary: Color.lerp(a.secondary, b.secondary, t)!,
    muted: Color.lerp(a.muted, b.muted, t)!,
    mutedForeground: Color.lerp(a.mutedForeground, b.mutedForeground, t)!,
    border: Color.lerp(a.border, b.border, t)!,
    input: Color.lerp(a.input, b.input, t)!,
    track: Color.lerp(a.track, b.track, t)!,
  );

  static const light = Grays(
    canvas: Color(0xfff8f8f8),
    card: Color(0xffffffff),
    foreground: Color(0xff181818),
    secondary: Color(0xffededed),
    muted: Color(0xfff4f4f4),
    mutedForeground: Color(0xff545454),
    border: Color(0xffe7e7e7),
    input: Color(0xffd4d4d4),
    track: Color(0xffededed),
  );

  static const dark = Grays(
    canvas: Color(0xff111111),
    card: Color(0xff1e1e1e),
    foreground: Color(0xfff2f2f2),
    secondary: Color(0xff303030),
    muted: Color(0xff262626),
    mutedForeground: Color(0xffa8a8a8),
    border: Color(0xff2c2c2c),
    input: Color(0xff3a3a3a),
    track: Color(0xff303030),
  );

  /// Los neutros de la marca de la plataforma (un tono apenas frío, docs/MARCA.md).
  static const rutinaClubLight = Grays(
    canvas: RcClaro.fondo,
    card: RcClaro.superficie,
    foreground: RcClaro.texto,
    secondary: RcClaro.superficie2,
    muted: RcNeutro.n50,
    mutedForeground: RcClaro.textoSuave,
    border: RcClaro.borde,
    input: RcNeutro.n300,
    track: RcClaro.superficie2,
  );

  static const rutinaClubDark = Grays(
    canvas: RcOscuro.fondo,
    card: RcOscuro.superficie,
    foreground: RcOscuro.texto,
    secondary: RcOscuro.superficie2,
    muted: Color(0xff262a31),
    mutedForeground: RcOscuro.textoSuave,
    border: RcOscuro.borde,
    input: Color(0xff4a505c),
    track: RcOscuro.superficie2,
  );
}

/// Tipografía de la marca de la plataforma: Bricolage Grotesque en títulos, Figtree en el texto.
abstract final class RcFont {
  static const text = 'Figtree';
  static const display = 'Bricolage Grotesque';

  /// Un título en Bricolage con el tamaño óptico, el peso y el interletrado del manual.
  static TextStyle title(double size, {Color? color, FontWeight weight = FontWeight.w800, double? height}) => TextStyle(
    fontFamily: display,
    fontSize: size,
    fontWeight: weight,
    fontVariations: [
      FontVariation('wght', weight.value.toDouble()),
      FontVariation('opsz', size.clamp(12, 96).toDouble()),
    ],
    letterSpacing: size * (size >= 39 ? RcTipo.interletradoDisplay : (size >= 20 ? -0.02 : 0)),
    height: height ?? (size >= 39 ? RcTipo.interlineadoTitulo : 1.2),
    color: color,
  );
}

class StatusColors {
  static const success = Color(0xff0b6b39);
  static const successSoft = Color(0xffe3f5ea);
  static const warning = Color(0xff7a4a00);
  static const warningSoft = Color(0xfffdf3df);
  static const danger = Color(0xffb42323);
  static const dangerSoft = Color(0xfffdeaea);

  /// Barras de datos: no la marca.
  static const data = Color(0xff0891b2);
}

/// Los colores de estado para el modo activo: en oscuro, superficies oscuras con su tinte y letra
/// clara (la crema y el verde/rojo profundos de [StatusColors] son para fondo claro).
extension StatusTones on BrandColors {
  Color get success => dark ? const Color(0xff7fdca6) : StatusColors.success;
  Color get successSoft => dark ? const Color(0xff12301f) : StatusColors.successSoft;
  Color get warning => dark ? const Color(0xffffcf73) : StatusColors.warning;
  Color get warningSoft => dark ? const Color(0xff33290f) : StatusColors.warningSoft;
  Color get danger => dark ? const Color(0xffff9e9e) : StatusColors.danger;
  Color get dangerSoft => dark ? const Color(0xff3a1717) : StatusColors.dangerSoft;
}

/// Los colores de la organización activa, ya calculados para su modo (claro u oscuro).
@immutable
class BrandColors extends ThemeExtension<BrandColors> {
  const BrandColors({
    required this.primary,
    required this.fill,
    required this.fillForeground,
    required this.fillHover,
    required this.soft,
    required this.softForeground,
    required this.grays,
    required this.dark,
    this.platform = false,
  });

  factory BrandColors.of(Brand brand) {
    if (brand.platform) return brand.dark ? rutinaClubDark : rutinaClubLight;
    final color = normalizeBrandColor(brand.color) ?? Brand.defaultColor;
    final palette = brandPalette(color);
    final t = brand.dark ? palette.dark : palette.light;
    return BrandColors(
      primary: hexColor(t.primary),
      fill: hexColor(t.fill),
      fillForeground: hexColor(t.fillForeground),
      fillHover: hexColor(t.fillHover),
      soft: hexColor(t.soft),
      softForeground: hexColor(t.softForeground),
      grays: brand.dark ? Grays.dark : Grays.light,
      dark: brand.dark,
    );
  }

  final Color primary;
  final Color fill;
  final Color fillForeground;
  final Color fillHover;
  final Color soft;
  final Color softForeground;
  final Grays grays;
  final bool dark;

  /// Es la marca de Rutina Club (Check): letra blanca en negrita sobre el naranja.
  final bool platform;

  /// Los tokens de docs/MARCA.md: el naranja con letra blanca en negrita encima (3,1:1, decisión del
  /// dueño); enlaces, foco e íconos sobre claro en el naranja para texto. Al tocar, el naranja se
  /// oscurece (bajo letra blanca, aclararlo bajaría del 3:1).
  static const rutinaClubLight = BrandColors(
    primary: RcClaro.primarioTexto,
    fill: RcClaro.primario,
    fillForeground: RcClaro.sobrePrimario,
    fillHover: Color(0xffe64a12),
    soft: Color(0xffffeee6),
    softForeground: RcClaro.primarioTexto,
    grays: Grays.rutinaClubLight,
    dark: false,
    platform: true,
  );

  static const rutinaClubDark = BrandColors(
    primary: RcOscuro.primarioTexto,
    fill: RcOscuro.primario,
    fillForeground: RcOscuro.sobrePrimario,
    fillHover: Color(0xffe64a12),
    soft: Color(0xff3a2419),
    softForeground: RcOscuro.primarioTexto,
    grays: Grays.rutinaClubDark,
    dark: true,
    platform: true,
  );

  static BrandColors read(BuildContext context) =>
      Theme.of(context).extension<BrandColors>() ?? BrandColors.of(Brand.fallback);

  @override
  BrandColors copyWith() => this;

  /// Al cambiar de organización la paleta se interpola: la app cambia de color sin saltos.
  @override
  BrandColors lerp(BrandColors? other, double t) {
    if (other == null) return this;
    Color c(Color a, Color b) => Color.lerp(a, b, t)!;
    return BrandColors(
      primary: c(primary, other.primary),
      fill: c(fill, other.fill),
      fillForeground: c(fillForeground, other.fillForeground),
      fillHover: c(fillHover, other.fillHover),
      soft: c(soft, other.soft),
      softForeground: c(softForeground, other.softForeground),
      grays: Grays.lerp(grays, other.grays, t),
      dark: t < 0.5 ? dark : other.dark,
      platform: t < 0.5 ? platform : other.platform,
    );
  }
}

ThemeData buildTheme(Brand brand) {
  final b = BrandColors.of(brand);
  final g = b.grays;
  // Rutina Club habla en Figtree; dentro de un gym la app sigue en Manrope (docs/MARCA.md).
  final font = brand.platform ? RcFont.text : 'Manrope';
  final scheme = ColorScheme(
    brightness: brand.dark ? Brightness.dark : Brightness.light,
    primary: b.fill,
    onPrimary: b.fillForeground,
    primaryContainer: b.soft,
    onPrimaryContainer: b.softForeground,
    secondary: b.primary,
    onSecondary: b.fillForeground,
    secondaryContainer: g.secondary,
    onSecondaryContainer: g.foreground,
    tertiary: StatusColors.data,
    onTertiary: Colors.white,
    error: StatusColors.danger,
    onError: Colors.white,
    errorContainer: StatusColors.dangerSoft,
    onErrorContainer: StatusColors.danger,
    surface: g.card,
    onSurface: g.foreground,
    onSurfaceVariant: g.mutedForeground,
    surfaceContainerLowest: g.card,
    surfaceContainerLow: g.canvas,
    surfaceContainer: g.card,
    surfaceContainerHigh: g.muted,
    surfaceContainerHighest: g.secondary,
    outline: g.input,
    outlineVariant: g.border,
    inverseSurface: g.foreground,
    onInverseSurface: g.card,
    inversePrimary: b.soft,
    surfaceTint: Colors.transparent,
  );
  const radius = BorderRadius.all(Radius.circular(16));
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: font,
    scaffoldBackgroundColor: g.canvas,
    extensions: [b],
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: g.foreground, displayColor: g.foreground),
    appBarTheme: AppBarTheme(
      backgroundColor: g.canvas,
      foregroundColor: g.foreground,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(fontFamily: font, fontSize: 18, fontWeight: FontWeight.w700, color: g.foreground),
    ),
    cardTheme: CardThemeData(
      color: g.card,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: const BorderRadius.all(Radius.circular(20)),
        side: BorderSide(color: g.border),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: b.fill,
        foregroundColor: b.fillForeground,
        minimumSize: const Size(64, 52),
        shape: const RoundedRectangleBorder(borderRadius: radius),
        textStyle: TextStyle(fontFamily: font, fontSize: 16, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: g.foreground,
        minimumSize: const Size(64, 48),
        side: BorderSide(color: g.input),
        shape: const RoundedRectangleBorder(borderRadius: radius),
        textStyle: TextStyle(fontFamily: font, fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: b.primary,
        textStyle: TextStyle(fontFamily: font, fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: g.card,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(
        borderRadius: const BorderRadius.all(Radius.circular(14)),
        borderSide: BorderSide(color: g.input),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: const BorderRadius.all(Radius.circular(14)),
        borderSide: BorderSide(color: g.input),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: const BorderRadius.all(Radius.circular(14)),
        borderSide: BorderSide(color: b.primary, width: 2),
      ),
      labelStyle: TextStyle(color: g.mutedForeground),
      floatingLabelStyle: TextStyle(color: b.primary),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: g.card,
      selectedColor: b.soft,
      labelStyle: TextStyle(fontFamily: font, color: g.foreground, fontWeight: FontWeight.w600),
      secondaryLabelStyle: TextStyle(fontFamily: font, color: b.softForeground, fontWeight: FontWeight.w700),
      side: BorderSide(color: g.border),
      shape: const StadiumBorder(),
      checkmarkColor: b.softForeground,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: g.card,
      indicatorColor: b.soft,
      surfaceTintColor: Colors.transparent,
      iconTheme: WidgetStateProperty.resolveWith(
        (s) => IconThemeData(color: s.contains(WidgetState.selected) ? b.softForeground : g.mutedForeground),
      ),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (s) => TextStyle(
          fontFamily: font,
          fontSize: 12,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
          color: s.contains(WidgetState.selected) ? b.primary : g.mutedForeground,
        ),
      ),
    ),
    dividerTheme: DividerThemeData(color: g.border, space: 1, thickness: 1),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: b.fill, linearTrackColor: g.track),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: g.card, surfaceTintColor: Colors.transparent),
    dialogTheme: DialogThemeData(backgroundColor: g.card, surfaceTintColor: Colors.transparent),
  );
}
