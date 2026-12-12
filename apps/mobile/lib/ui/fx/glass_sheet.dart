import 'dart:math' as math;
import 'dart:ui' show ImageFilter;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../common.dart';
import 'brand_fx.dart';
import 'motion.dart';

/// Hoja de vidrio: el fondo se desenfoca y oscurece y la hoja sube con resorte desde abajo.
/// Se abre sobre el navegador raíz, así queda por encima de la barra flotante.
/// El margen del contenido de una hoja (la hoja no lo pone: cada una decide su ancho).
const sheetPadding = EdgeInsets.fromLTRB(22, 14, 22, 18);

Future<T?> showGlassSheet<T>(BuildContext context, {required WidgetBuilder builder, String barrierLabel = 'Cerrar'}) {
  HapticFeedback.lightImpact();
  final reduced = Motion.reduced(context);
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: true,
    barrierLabel: barrierLabel,
    barrierColor: Colors.transparent,
    transitionDuration: reduced ? Duration.zero : const Duration(milliseconds: 560),
    pageBuilder: (context, _, _) => GlassSheet(child: Builder(builder: builder)),
    transitionBuilder: (context, a, _, child) {
      final blur = CurvedAnimation(parent: a, curve: Curves.easeOut);
      final slide = CurvedAnimation(parent: a, curve: Motion.bouncyCurve, reverseCurve: Curves.easeInCubic);
      return Stack(
        children: [
          Positioned.fill(
            child: AnimatedBuilder(
              animation: blur,
              builder: (context, _) => BackdropFilter(
                filter: ImageFilter.blur(sigmaX: 8 * blur.value, sigmaY: 8 * blur.value),
                child: ColoredBox(color: Colors.black.withValues(alpha: 0.38 * blur.value)),
              ),
            ),
          ),
          AnimatedBuilder(
            animation: slide,
            builder: (context, child) => FractionalTranslation(translation: Offset(0, 1 - slide.value), child: child),
            child: child,
          ),
        ],
      );
    },
  );
}

/// La tarjeta flotante de la hoja: esquinas grandes, separada de los bordes, con su asa.
class GlassSheet extends StatelessWidget {
  const GlassSheet({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    // Con el teclado abierto la hoja sube por encima de él.
    final bottom = math.max(MediaQuery.paddingOf(context).bottom, MediaQuery.viewInsetsOf(context).bottom);
    return Align(
      alignment: Alignment.bottomCenter,
      child: Padding(
        // Arriba deja la barra de estado y un respiro: una hoja alta (letra grande, pantalla
        // chica) se desplaza por dentro en vez de desbordarse.
        padding: EdgeInsets.fromLTRB(12, MediaQuery.paddingOf(context).top + 24, 12, 12 + bottom),
        child: Material(
          type: MaterialType.transparency,
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: g.card,
              borderRadius: BorderRadius.circular(32),
              border: Border.all(color: (b.dark ? Colors.white : Colors.black).withValues(alpha: 0.06)),
              boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.25), blurRadius: 40, offset: const Offset(0, 16))],
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    margin: const EdgeInsets.only(top: 10),
                    width: 40,
                    height: 5,
                    decoration: BoxDecoration(color: g.border, borderRadius: BorderRadius.circular(3)),
                  ),
                ),
                Flexible(child: child),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Confirmación en hoja de vidrio. Devuelve `true` solo si se toca la acción principal.
Future<bool> showConfirmSheet(
  BuildContext context, {
  required String title,
  required String message,
  required String confirm,
  required String cancel,
  IconData icon = Icons.flag_rounded,
  bool danger = false,
}) async {
  final ok = await showGlassSheet<bool>(
    context,
    barrierLabel: cancel,
    builder: (_) =>
        _ConfirmSheet(title: title, message: message, confirm: confirm, cancel: cancel, icon: icon, danger: danger),
  );
  return ok ?? false;
}

class _ConfirmSheet extends StatelessWidget {
  const _ConfirmSheet({
    required this.title,
    required this.message,
    required this.confirm,
    required this.cancel,
    required this.icon,
    this.danger = false,
  });

  /// Algo que no se deshace: el ícono y el botón van en rojo.
  final bool danger;
  final String title;
  final String message;
  final String confirm;
  final String cancel;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    const red = LinearGradient(colors: [Color(0xffef4444), Color(0xffb91c1c)]);
    final accent = danger ? red : b.heroGradient;
    final glow = danger ? const Color(0x55ef4444) : b.glow;
    return Padding(
      padding: const EdgeInsets.fromLTRB(22, 14, 22, 18),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 60,
              height: 60,
              decoration: BoxDecoration(
                gradient: accent,
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: glow, blurRadius: 20, offset: const Offset(0, 8))],
              ),
              child: Icon(icon, color: danger ? Colors.white : b.fillForeground, size: 28),
            ),
          ),
          const SizedBox(height: 16),
          Text(
            title,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.5),
          ),
          const SizedBox(height: 6),
          Text(
            message,
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: g.mutedForeground),
          ),
          const SizedBox(height: 22),
          Row(
            children: [
              Expanded(
                child: Semantics(
                  button: true,
                  child: Pressable(
                    onTap: () => Navigator.pop(context, false),
                    child: Container(
                      height: 56,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(18)),
                      child: Text(
                        cancel,
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: g.foreground),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Semantics(
                  button: true,
                  child: Pressable(
                    onTap: () => Navigator.pop(context, true),
                    child: Container(
                      height: 56,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        gradient: accent,
                        borderRadius: BorderRadius.circular(18),
                        boxShadow: [BoxShadow(color: glow, blurRadius: 16, offset: const Offset(0, 6))],
                      ),
                      child: Text(
                        confirm,
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: danger ? Colors.white : b.fillForeground,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
