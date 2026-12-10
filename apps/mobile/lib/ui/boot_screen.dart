import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'auth/entry.dart' show EntryMark;
import 'common.dart';
import 'fx/brand_fx.dart';
import 'fx/mesh.dart';
import 'fx/motion.dart';

/// Mientras se recupera la sesión guardada: la malla de la marca y el logo respirando, sin spinner.
/// Es el mismo fondo y el mismo logo de la entrada y del splash: al terminar, el logo vuela a la
/// bienvenida o a la cabecera de Hoy.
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

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: b.deepTone,
        body: Stack(
          children: [
            const Positioned.fill(child: BrandMesh()),
            Center(
              child: Semantics(
                label: 'Cargando Rutina Club',
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // Compensa el nombre de abajo: el logo queda en el centro exacto, donde lo
                    // deja el splash nativo, y del mismo tamaño.
                    const SizedBox(height: 44),
                    AnimatedBuilder(
                      animation: _breath,
                      builder: (context, child) =>
                          Transform.scale(scale: 1 + 0.05 * Curves.easeInOut.transform(_breath.value), child: child),
                      child: const EntryMark(size: 104),
                    ),
                    const SizedBox(height: 18),
                    Entrance(
                      index: 0,
                      delay: const Duration(milliseconds: 150),
                      child: Text(
                        'Rutina Club',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 22,
                          height: 1.2,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.4,
                          shadows: [Shadow(color: b.deepTone.withValues(alpha: 0.4), blurRadius: 12)],
                        ),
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
