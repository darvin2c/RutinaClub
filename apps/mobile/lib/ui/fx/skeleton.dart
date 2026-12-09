import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import 'motion.dart';

/// Brillo que recorre los bloques de [child] (dibujados con [Bone]).
class Shimmer extends StatefulWidget {
  const Shimmer({super.key, required this.child});
  final Widget child;

  @override
  State<Shimmer> createState() => _ShimmerState();
}

class _ShimmerState extends State<Shimmer> with SingleTickerProviderStateMixin {
  late final AnimationController _t = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _t.stop();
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
  Widget build(BuildContext context) {
    final g = BrandColors.read(context).grays;
    return AnimatedBuilder(
      animation: _t,
      builder: (context, child) => ShaderMask(
        blendMode: BlendMode.srcATop,
        shaderCallback: (rect) {
          final x = -1.5 + _t.value * 3;
          return LinearGradient(
            begin: Alignment(x - 0.6, -0.3),
            end: Alignment(x + 0.6, 0.3),
            colors: [g.secondary, Color.lerp(g.secondary, g.card, 0.75)!, g.secondary],
          ).createShader(rect);
        },
        child: child,
      ),
      child: widget.child,
    );
  }
}

/// Un hueso del esqueleto: bloque redondeado del color de carga.
class Bone extends StatelessWidget {
  const Bone({super.key, this.width, required this.height, this.radius = 14});
  final double? width;
  final double height;
  final double radius;

  @override
  Widget build(BuildContext context) => Container(
        width: width,
        height: height,
        decoration: BoxDecoration(
          color: BrandColors.read(context).grays.secondary,
          borderRadius: BorderRadius.circular(radius),
        ),
      );
}
