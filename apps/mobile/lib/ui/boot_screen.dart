import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../core/theme/app_theme.dart';
import '../models/org.dart';
import 'auth/entry.dart' show EntryMark;
import 'brand/rc_logo.dart';
import 'fx/mesh.dart';
import 'fx/motion.dart';

/// Mientras se recupera la sesión guardada: la malla naranja de Rutina Club y el símbolo
/// respirando, sin spinner. Siempre es la marca de la plataforma (aún no hay gym), con el símbolo
/// donde y del tamaño que lo deja el splash nativo; al terminar vuela a la bienvenida o a Hoy.
class BootScreen extends StatefulWidget {
  const BootScreen({super.key});

  @override
  State<BootScreen> createState() => _BootScreenState();
}

class _BootScreenState extends State<BootScreen> with SingleTickerProviderStateMixin {
  late final _breath = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _breath.stop();
    } else if (!_breath.isAnimating) {
      _breath.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _breath.dispose();
    super.dispose();
  }

  /// Ancho de la tinta del símbolo en el splash de Android 12+: la capa de frente del ícono
  /// (46 de 108 dp) dibujada a 288 dp.
  static const splashSymbol = 46 / 108 * 288;

  @override
  Widget build(BuildContext context) {
    final dark = MediaQuery.platformBrightnessOf(context) == Brightness.dark;
    return Theme(
      data: buildTheme(dark ? Brand.rutinaClubDark : Brand.rutinaClub),
      child: Builder(builder: _content),
    );
  }

  Widget _content(BuildContext context) {
    final b = BrandColors.read(context);
    final wordmark = RcWordmark.sizeFor(22);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: b.fill,
        body: Stack(
          children: [
            const Positioned.fill(child: BrandMesh()),
            Positioned.fill(
              child: Semantics(
                label: 'Cargando Rutina Club',
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    // El símbolo en el centro exacto, como en el splash.
                    AnimatedBuilder(
                      animation: _breath,
                      builder: (context, child) =>
                          Transform.scale(scale: 1 + 0.04 * Curves.easeInOut.transform(_breath.value), child: child),
                      child: const EntryMark(size: splashSymbol / 0.92),
                    ),
                    // El nombre aparece debajo, a media mayúscula más lo que sobra de la caja.
                    Transform.translate(
                      offset: Offset(0, splashSymbol * RcSymbol.aspect / 2 + 28 + wordmark.height / 2),
                      child: Entrance(
                        index: 0,
                        delay: const Duration(milliseconds: 150),
                        child: RcWordmark(capHeight: 22, color: b.fillForeground),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
