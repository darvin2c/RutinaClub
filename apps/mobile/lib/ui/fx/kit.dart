import 'dart:ui' show ImageFilter;

import 'package:flutter/physics.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import 'brand_fx.dart';
import 'motion.dart';

/// Botón principal: degradado de la marca, sombra de color, resorte y háptica. Mientras trabaja
/// muestra tres puntos que laten (nunca un spinner solo). Con [secondary] es la versión sobria.
class BrandButton extends StatelessWidget {
  const BrandButton({
    super.key,
    required this.label,
    this.icon,
    this.onTap,
    this.busy = false,
    this.secondary = false,
    this.height = 56,
    this.compact = false,
  });

  final String label;
  final IconData? icon;
  final VoidCallback? onTap;
  final bool busy;
  final bool secondary;
  final double height;

  /// Solo el ícono y el texto, sin estirarse (en filas).
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    final enabled = onTap != null && !busy;
    final fg = secondary ? g.foreground : (enabled || busy ? b.fillForeground : g.mutedForeground);
    final content = Row(
      mainAxisSize: compact ? MainAxisSize.min : MainAxisSize.max,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (busy)
          PulseDots(color: fg)
        else ...[
          if (icon != null) ...[Icon(icon, color: fg, size: 21), const SizedBox(width: 9)],
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: fg, letterSpacing: -0.1),
            ),
          ),
        ],
      ],
    );
    return Semantics(
      // Nodo propio: si no, TalkBack funde el botón con todo lo que lo rodea (una tarjeta entera
      // se leía como un solo botón).
      container: true,
      button: true,
      enabled: enabled,
      label: busy ? '$label, enviando' : null,
      child: Pressable(
        onTap: enabled ? onTap : null,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOutCubic,
          height: height,
          padding: const EdgeInsets.symmetric(horizontal: 18),
          decoration: BoxDecoration(
            gradient: !secondary && (enabled || busy) ? b.heroGradient : null,
            color: secondary ? g.card : (enabled || busy ? null : g.secondary),
            borderRadius: BorderRadius.circular(height * 0.34),
            border: secondary ? Border.all(color: b.dark ? Colors.white.withValues(alpha: 0.08) : g.border) : null,
            boxShadow: secondary
                ? b.softShadow
                : enabled || busy
                ? [BoxShadow(color: b.glow, blurRadius: 18, offset: const Offset(0, 8))]
                : null,
          ),
          child: content,
        ),
      ),
    );
  }
}

/// Tres puntos que laten en secuencia: "trabajando".
class PulseDots extends StatefulWidget {
  const PulseDots({super.key, required this.color, this.size = 7});
  final Color color;
  final double size;

  @override
  State<PulseDots> createState() => _PulseDotsState();
}

class _PulseDotsState extends State<PulseDots> with SingleTickerProviderStateMixin {
  late final _t = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _t.value = 0.5;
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
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _t,
    builder: (context, _) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 0; i < 3; i++)
          Builder(
            builder: (context) {
              final p = ((_t.value - i * 0.18) % 1.0);
              final k = p < 0.5 ? Curves.easeOut.transform(p * 2) : Curves.easeIn.transform(2 - p * 2);
              return Container(
                margin: EdgeInsets.symmetric(horizontal: widget.size * 0.4),
                width: widget.size,
                height: widget.size,
                transform: Matrix4.translationValues(0, -widget.size * 0.6 * k, 0),
                decoration: BoxDecoration(
                  color: widget.color.withValues(alpha: 0.45 + 0.55 * k),
                  shape: BoxShape.circle,
                ),
              );
            },
          ),
      ],
    ),
  );
}

/// Opciones en píldoras: la elegida se llena con el degradado de la marca y rebota; vibra al
/// cambiar. Con [onDark] se ve sobre fondos oscuros (vidrio claro).
class PillChoice<T> extends StatelessWidget {
  const PillChoice({
    super.key,
    required this.options,
    required this.selected,
    required this.label,
    required this.onSelect,
    this.onDark = false,
    this.leading,
    this.alignment = WrapAlignment.start,
  });

  final WrapAlignment alignment;
  final List<T> options;
  final T? selected;
  final String Function(T) label;
  final ValueChanged<T> onSelect;
  final bool onDark;
  final Widget Function(T, bool selected)? leading;

  @override
  Widget build(BuildContext context) => Wrap(
    alignment: alignment,
    spacing: 8,
    runSpacing: 8,
    children: [
      for (final o in options)
        Pill(
          label: label(o),
          selected: o == selected,
          onDark: onDark,
          leading: leading?.call(o, o == selected),
          onTap: () {
            if (o != selected) HapticFeedback.selectionClick();
            onSelect(o);
          },
        ),
    ],
  );
}

class Pill extends StatelessWidget {
  const Pill({super.key, required this.label, required this.selected, required this.onTap, this.onDark = false, this.leading});
  final String label;
  final bool selected;
  final VoidCallback onTap;
  final bool onDark;
  final Widget? leading;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    final fg = selected ? b.fillForeground : (onDark ? Colors.white : g.foreground);
    return Semantics(
      button: true,
      selected: selected,
      child: Pressable(
        haptic: false,
        scale: 0.93,
        onTap: onTap,
        // El rebote va en la escala: interpolar sombras con una curva que se pasa de 1 daría
        // desenfoques negativos.
        child: TweenAnimationBuilder<double>(
          key: ValueKey(selected),
          tween: Tween(begin: selected ? 0.9 : 1.0, end: 1.0),
          duration: const Duration(milliseconds: 520),
          curve: Motion.bouncyCurve,
          builder: (context, v, child) => Transform.scale(scale: v, child: child),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 260),
            curve: Curves.easeOutCubic,
            constraints: const BoxConstraints(minHeight: 44),
            padding: EdgeInsets.symmetric(horizontal: selected ? 16 : 14, vertical: 10),
            decoration: BoxDecoration(
              gradient: selected ? b.heroGradient : null,
              color: selected ? null : (onDark ? Colors.white.withValues(alpha: 0.10) : g.card),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(
                color: selected
                    ? Colors.transparent
                    : onDark
                    ? Colors.white.withValues(alpha: 0.14)
                    : (b.dark ? Colors.white.withValues(alpha: 0.07) : g.border),
              ),
              boxShadow: selected ? [BoxShadow(color: b.glow, blurRadius: 14, offset: const Offset(0, 5))] : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (leading != null) ...[
                  IconTheme.merge(
                    data: IconThemeData(color: fg, size: 17),
                    child: leading!,
                  ),
                  const SizedBox(width: 6),
                ],
                Flexible(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: fg),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Botón redondo de ícono con resorte (agregar, más, menos…).
class RoundIconButton extends StatelessWidget {
  const RoundIconButton({super.key, required this.icon, required this.tooltip, this.onTap, this.size = 44, this.filled = false});
  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final double size;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final enabled = onTap != null;
    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        enabled: enabled,
        label: tooltip,
        // excludeSemantics se lleva el toque del Pressable: va aquí para TalkBack.
        onTap: onTap,
        excludeSemantics: true,
        child: Pressable(
          scale: 0.88,
          onTap: onTap,
          child: AnimatedOpacity(
            duration: const Duration(milliseconds: 200),
            opacity: enabled ? 1 : 0.4,
            child: Container(
              width: size < 48 ? 48 : size,
              height: size < 48 ? 48 : size,
              alignment: Alignment.center,
              child: Container(
                width: size,
                height: size,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: filled ? b.heroGradient : null,
                  color: filled ? null : b.soft,
                  boxShadow: filled ? [BoxShadow(color: b.glow, blurRadius: 12, offset: const Offset(0, 4))] : null,
                ),
                child: Icon(icon, size: size * 0.5, color: filled ? b.fillForeground : b.softForeground),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Título grande de pantalla con una línea de contexto arriba (fecha, plan…).
class ScreenTitle extends StatelessWidget {
  const ScreenTitle({super.key, required this.title, this.eyebrow, this.subtitle, this.trailing});
  static const _titleStyle = TextStyle(fontSize: 34, fontWeight: FontWeight.w800, letterSpacing: -1.2, height: 1.15);
  final String title;
  final String? eyebrow;
  final String? subtitle;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final g = BrandColors.read(context).grays;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (eyebrow != null)
                Text(
                  eyebrow!.toUpperCase(),
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 1.4, color: g.mutedForeground),
                ),
              // Una sola palabra ("Progreso") no se parte en dos con la letra grande: se achica.
              if (title.contains(' '))
                Text(title, style: _titleStyle)
              else
                FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(title, maxLines: 1, style: _titleStyle),
                ),
              if (subtitle != null) ...[
                const SizedBox(height: 2),
                Text(
                  subtitle!,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: g.mutedForeground),
                ),
              ],
            ],
          ),
        ),
        ?trailing,
      ],
    );
  }
}

OverlayEntry? _toastEntry;

/// Alto que ocupa ahora la franja del aviso bajo la barra de estado (0 sin aviso; crece y se
/// encoge con él). Las pantallas sin barra arriba (Entrar) corren su contenido esta medida, así
/// el aviso nunca tapa el logo ni el título.
final toastLane = ValueNotifier<double>(0);

/// Aviso breve: una píldora de vidrio baja desde la barra de estado con resorte, se queda unos
/// segundos y sube. Con [error] va en rojo y vibra distinto. Se descarta deslizándola hacia arriba.
void showToast(BuildContext context, String text, {bool error = false}) {
  final overlay = Overlay.maybeOf(context, rootOverlay: true);
  if (overlay == null) return;
  showToastIn(overlay, text, error: error, brand: BrandColors.read(context));
}

/// Como [showToast], con la capa y la marca tomadas antes: para avisar después de que la pantalla
/// que lo pide ya se cerró (p. ej. al eliminar la cuenta). Sin [brand] toma la marca de la app
/// en cada cuadro: la de la pantalla a la que se llega, no la de la que se fue.
void showToastIn(OverlayState overlay, String text, {bool error = false, BrandColors? brand}) {
  if (!overlay.mounted) return;
  _toastEntry?.remove();
  _toastEntry = null;
  error ? HapticFeedback.heavyImpact() : HapticFeedback.lightImpact();
  late final OverlayEntry entry;
  entry = OverlayEntry(
    builder: (_) => _Toast(
      text: text,
      error: error,
      brand: brand,
      onDone: () {
        if (_toastEntry == entry) _toastEntry = null;
        if (entry.mounted) entry.remove();
      },
    ),
  );
  _toastEntry = entry;
  overlay.insert(entry);
}

class _Toast extends StatefulWidget {
  const _Toast({required this.text, required this.error, required this.brand, required this.onDone});
  final String text;
  final bool error;
  final BrandColors? brand;
  final VoidCallback onDone;

  @override
  State<_Toast> createState() => _ToastState();
}

class _ToastState extends State<_Toast> with SingleTickerProviderStateMixin {
  late final _c = AnimationController.unbounded(vsync: this)..addListener(_reportLane);
  final _pill = GlobalKey();
  bool _leaving = false;

  /// La franja: margen de arriba, la píldora y el fundido de abajo, según cuánto bajó.
  void _reportLane() {
    final h = (_pill.currentContext?.findRenderObject() as RenderBox?)?.size.height ?? 52;
    toastLane.value = (8 + h + 26) * _c.value.clamp(0.0, 1.0);
  }

  @override
  void initState() {
    super.initState();
    // initState no puede leer MediaQuery: "reducir movimiento" se toma de la plataforma.
    if (WidgetsBinding.instance.platformDispatcher.accessibilityFeatures.disableAnimations) {
      _c.value = 1;
    } else {
      _c.animateWith(SpringSimulation(const SpringDescription(mass: 1, stiffness: 320, damping: 22), 0, 1, 0));
    }
    Future<void>.delayed(Duration(milliseconds: 2600 + widget.text.length * 25), _leave);
  }

  Future<void> _leave() async {
    if (_leaving || !mounted) return;
    _leaving = true;
    await _c.animateTo(-0.2, duration: const Duration(milliseconds: 260), curve: Curves.easeInCubic);
    widget.onDone();
  }

  @override
  void dispose() {
    // Otro aviso que la reemplaza ya informa su propia franja.
    if (_toastEntry == null) toastLane.value = 0;
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = widget.brand ?? BrandColors.read(context);
    final top = MediaQuery.paddingOf(context).top;
    final fg = b.dark ? Colors.white : const Color(0xFF14151A);
    final accent = widget.error ? b.danger : b.fill;
    final canvas = b.grays.canvas;
    // El aviso va en su propia franja: el fondo de la pantalla, opaco, tapa la barra de arriba
    // (título, botón de volver, encabezados que pasan por detrás) y se funde hacia abajo. Así nunca
    // se lee el aviso encima de otro texto.
    return Positioned(
      left: 0,
      right: 0,
      top: 0,
      child: AnimatedBuilder(
        animation: _c,
        builder: (context, child) {
          final v = _c.value;
          return Stack(
            children: [
              Positioned.fill(
                child: IgnorePointer(
                  child: Opacity(
                    opacity: v.clamp(0.0, 1.0),
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [canvas, canvas, canvas.withValues(alpha: 0)],
                          stops: const [0, 0.78, 1],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: EdgeInsets.fromLTRB(16, top + 8, 16, 26),
                child: Opacity(
                  opacity: v.clamp(0.0, 1.0),
                  child: Transform.translate(
                    offset: Offset(0, (v - 1) * 70),
                    child: Transform.scale(scale: 0.9 + 0.1 * v.clamp(0.0, 1.2), child: child),
                  ),
                ),
              ),
            ],
          );
        },
        // El Overlay no trae Material: sin esto el texto sale con el estilo de error de Flutter.
        child: Material(
          type: MaterialType.transparency,
          child: Center(
            child: GestureDetector(
              onVerticalDragUpdate: (d) {
                if (d.delta.dy < -2) _leave();
              },
              onTap: _leave,
              child: Semantics(
                liveRegion: true,
                label: widget.text,
                excludeSemantics: true,
                child: ClipRRect(
                  key: _pill,
                  borderRadius: BorderRadius.circular(22),
                  child: BackdropFilter(
                    filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 52),
                      padding: const EdgeInsets.fromLTRB(8, 8, 18, 8),
                      decoration: BoxDecoration(
                        color: b.dark ? const Color(0xFF1E2026) : Colors.white,
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: (b.dark ? Colors.white : Colors.black).withValues(alpha: 0.07)),
                        boxShadow: [
                          BoxShadow(color: Colors.black.withValues(alpha: 0.12), blurRadius: 24, offset: const Offset(0, 10)),
                        ],
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 34,
                            height: 34,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              gradient: widget.error ? null : b.heroGradient,
                              color: widget.error ? b.dangerSoft : null,
                            ),
                            child: Icon(
                              widget.error ? Icons.priority_high_rounded : Icons.check_rounded,
                              size: 19,
                              color: widget.error ? accent : b.fillForeground,
                            ),
                          ),
                          const SizedBox(width: 11),
                          Flexible(
                            child: Text(
                              widget.text,
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: fg, height: 1.3),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
