import 'package:material_ui/material_ui.dart';

import 'common.dart';
import 'fx/brand_fx.dart';
import 'fx/motion.dart';

/// Mientras se recupera la sesión guardada: la marca respira sobre el halo, sin spinner.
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
    return Scaffold(
      body: BrandBackdrop(
        child: Center(
          child: Semantics(
            label: 'Cargando Rutina Club',
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                // Compensa la marca de abajo: el logo queda en el centro exacto, donde lo deja el
                // splash nativo, y del mismo tamaño (sin salto al pasar de uno a otro).
                const SizedBox(height: 48),
                AnimatedBuilder(
                  animation: _breath,
                  builder: (context, child) {
                    final t = Curves.easeInOut.transform(_breath.value);
                    // La misma marca que encabeza Entrar: vuela hasta allí (Hero) al no haber sesión.
                    return Transform.scale(
                      scale: 1 + 0.06 * t,
                      child: Hero(
                        tag: 'app-mark',
                        child: Container(
                        width: 104,
                        height: 104,
                        decoration: BoxDecoration(
                          gradient: b.heroGradient,
                          borderRadius: BorderRadius.circular(32),
                          boxShadow: [BoxShadow(color: b.glow, blurRadius: 24 + 16 * t, offset: const Offset(0, 10))],
                        ),
                        child: child,
                        ),
                      ),
                    );
                  },
                  child: Icon(Icons.fitness_center_rounded, color: b.fillForeground, size: 50),
                ),
                const SizedBox(height: 18),
                const Entrance(
                  index: 0,
                  delay: Duration(milliseconds: 150),
                  child: Text('Rutina Club', style: TextStyle(fontSize: 24, height: 1.25, fontWeight: FontWeight.w800, letterSpacing: -0.6)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
