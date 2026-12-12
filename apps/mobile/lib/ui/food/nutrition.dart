import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/diet.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glow_ring.dart';
import '../fx/motion.dart';
import '../fx/rolling_number.dart';

/// Anillo de kcal del día con las tres barras de macros al lado. Sin meta y sin nada registrado
/// muestra el plato vacío (un anillo con ceros no dice nada).
class NutritionRow extends StatelessWidget {
  const NutritionRow({
    super.key,
    required this.totals,
    required this.targets,
    this.ringSize = 148,
    this.emptyText,
    this.memory,
  });

  /// Prefijo para recordar lo mostrado ([Shown]); sin él, todo se anima al aparecer.
  final String? memory;
  final Macros totals;
  final Macros? targets;
  final double ringSize;
  final String? emptyText;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    final t = targets?.kcal ?? 0;
    if (targets == null && totals.kcal <= 0) {
      return Row(
        children: [
          EmptyPlate(color: b.fill, track: g.track),
          const SizedBox(width: 18),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Aún sin dieta', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                Muted(emptyText ?? 'Tu nutricionista te la asignará. Mientras, toma foto a tus platos y lleva la cuenta.', size: 13),
              ],
            ),
          ),
        ],
      );
    }
    return Row(
      children: [
        Semantics(
          label: t > 0 ? '${totals.kcal.round()} de ${t.round()} kilocalorías' : '${totals.kcal.round()} kilocalorías',
          excludeSemantics: true,
          child: GlowRing(
            value: t <= 0 ? 0 : totals.kcal / t,
            colors: b.ringColors,
            track: g.track,
            size: ringSize,
            stroke: ringSize * 0.108,
            memory: memory == null ? null : '$memory.ring',
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                RollingNumber(
                  number(totals.kcal),
                  memory: memory == null ? null : '$memory.kcal',
                  style: TextStyle(fontSize: ringSize * 0.216, fontWeight: FontWeight.w800, letterSpacing: -1),
                ),
                const SizedBox(height: 2),
                Text(
                  t > 0 ? 'de ${number(t)} kcal' : 'kcal',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: g.mutedForeground),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(width: 20),
        Expanded(
          child: Column(
            children: [
              MacroLine(memory: memory == null ? null : '$memory.protein', label: 'Proteína', value: totals.proteinG, target: targets?.proteinG, color: b.fill, index: 0),
              const SizedBox(height: 12),
              MacroLine(memory: memory == null ? null : '$memory.carbs', label: 'Carbos', value: totals.carbsG, target: targets?.carbsG, color: b.accentTone, index: 1),
              const SizedBox(height: 12),
              MacroLine(memory: memory == null ? null : '$memory.fat', label: 'Grasas', value: totals.fatG, target: targets?.fatG, color: b.deepTone, index: 2),
            ],
          ),
        ),
      ],
    );
  }
}

/// "quedan 903 kcal" / "pasaste 120 kcal".
class KcalLeftChip extends StatelessWidget {
  const KcalLeftChip({super.key, required this.left});
  final double left;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: left >= 0 ? b.soft : context.brand.warningSoft, borderRadius: BorderRadius.circular(12)),
      child: Text(
        left >= 0 ? 'quedan ${number(left)} kcal' : 'pasaste ${number(-left)} kcal',
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: left >= 0 ? b.softForeground : context.brand.warning),
      ),
    );
  }
}

class MacroLine extends StatelessWidget {
  const MacroLine({
    super.key,
    required this.label,
    required this.value,
    required this.target,
    required this.color,
    required this.index,
    this.memory,
  });
  final String? memory;
  final String label;
  final double value;
  final double? target;
  final Color color;
  final int index;

  @override
  Widget build(BuildContext context) {
    final g = BrandColors.read(context).grays;
    final t = target ?? 0;
    final progress = t <= 0 ? 0.0 : (value / t).clamp(0.0, 1.0);
    // Pasarse más de un 5 % se ve: la barra y la cifra en ámbar, como la vuelta extra del anillo.
    final over = t > 0 && value > t * 1.05;
    return Semantics(
      label: t > 0 ? '$label ${value.round()} de ${t.round()} gramos' : '$label ${value.round()} gramos',
      excludeSemantics: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // El nombre arriba y la cifra abajo: en una columna angosta (tres macros a 360 dp, letra
          // grande) la cifra se achica antes que cortarse.
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: g.mutedForeground),
          ),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                RollingNumber(
                  '${value.round()}',
                  memory: memory,
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: over ? RingPainter.overColor : null),
                ),
                Text(
                  t > 0 ? ' / ${t.round()} g' : ' g',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: g.mutedForeground),
                ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          GrowBar(
            value: progress,
            color: over ? RingPainter.overColor : color,
            track: g.track,
            delay: index * 90,
            memory: memory == null ? null : '$memory.bar',
          ),
        ],
      ),
    );
  }
}

/// Vacío: anillo punteado que gira despacio con un ícono (cubiertos por defecto).
class EmptyPlate extends StatefulWidget {
  const EmptyPlate({super.key, required this.color, required this.track, this.icon = Icons.restaurant_rounded});
  final Color color;
  final Color track;
  final IconData icon;

  @override
  State<EmptyPlate> createState() => _EmptyPlateState();
}

class _EmptyPlateState extends State<EmptyPlate> with SingleTickerProviderStateMixin {
  late final _spin = AnimationController(vsync: this, duration: const Duration(seconds: 18));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _spin.stop();
    } else if (!_spin.isAnimating) {
      _spin.repeat();
    }
  }

  @override
  void dispose() {
    _spin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: 104,
    child: Stack(
      alignment: Alignment.center,
      children: [
        RotationTransition(
          turns: _spin,
          child: CustomPaint(
            size: const Size.square(104),
            painter: _DashedRing(color: widget.color.withValues(alpha: 0.55), track: widget.track),
          ),
        ),
        Container(
          width: 62,
          height: 62,
          decoration: BoxDecoration(shape: BoxShape.circle, color: widget.color.withValues(alpha: 0.14)),
          child: Icon(widget.icon, color: widget.color, size: 28),
        ),
      ],
    ),
  );
}

class _DashedRing extends CustomPainter {
  _DashedRing({required this.color, required this.track});
  final Color color;
  final Color track;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.shortestSide / 2 - 5;
    canvas.drawCircle(
      c,
      r,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 10
        ..color = track,
    );
    const n = 24;
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round
      ..color = color;
    for (var i = 0; i < n; i++) {
      final a = i / n * 2 * math.pi;
      canvas.drawArc(Rect.fromCircle(center: c, radius: r), a, 2 * math.pi / n * 0.35, false, p);
    }
  }

  @override
  bool shouldRepaint(_DashedRing old) => old.color != color || old.track != track;
}

/// Barra que crece con resorte.
class GrowBar extends StatelessWidget {
  const GrowBar({
    super.key,
    required this.value,
    required this.color,
    required this.track,
    this.height = 8,
    this.delay = 0,
    this.memory,
  });
  final double value;
  final Color color;
  final Color track;
  final double height;
  final int delay;

  /// Recuerda el valor en la sesión ([Shown]): al volver a armarse no crece de nuevo.
  final String? memory;

  @override
  Widget build(BuildContext context) {
    Widget bar(double v) => LayoutBuilder(
      builder: (context, box) => Stack(
        children: [
          Container(
            height: height,
            decoration: BoxDecoration(color: track, borderRadius: BorderRadius.circular(height)),
          ),
          Container(
            height: height,
            width: (box.maxWidth * v.clamp(0.0, 1.05)).clamp(v > 0 ? height : 0, box.maxWidth),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(height),
              gradient: LinearGradient(colors: [Color.lerp(color, Colors.white, 0.25)!, color]),
              boxShadow: [BoxShadow(color: color.withValues(alpha: 0.35), blurRadius: 8, offset: const Offset(0, 2))],
            ),
          ),
        ],
      ),
    );
    if (Motion.reduced(context)) return bar(value);
    return ShownTween(
      memory: memory,
      value: value,
      from: 0,
      duration: Duration(milliseconds: 1300 + delay),
      curve: Motion.gentleCurve,
      builder: (context, v) => bar(v),
    );
  }
}

/// Intercambios del plan: la cantidad en una burbuja de la marca y el grupo con mayúscula
/// ("1 frutas" se leía mal).
class ExchangeChip extends StatelessWidget {
  const ExchangeChip({super.key, required this.count, required this.group});
  final String count;
  final String group;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    final name = group.isEmpty ? group : group[0].toUpperCase() + group.substring(1).toLowerCase();
    return Semantics(
      label: '$count de $name',
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.fromLTRB(4, 4, 10, 4),
        decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(12)),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              constraints: const BoxConstraints(minWidth: 20),
              height: 20,
              padding: const EdgeInsets.symmetric(horizontal: 5),
              alignment: Alignment.center,
              decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(10)),
              child: Text(
                count,
                style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: b.softForeground, fontFeatures: const [FontFeature.tabularFigures()]),
              ),
            ),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Mini dona con el reparto de kcal entre proteína, carbos y grasas (los colores de las barras):
/// cada registro se reconoce de un vistazo. Se dibuja al aparecer.
class MacroDonut extends StatelessWidget {
  const MacroDonut({super.key, required this.macros, this.size = 44});
  final Macros macros;
  final double size;

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    final p = macros.proteinG * 4, c = macros.carbsG * 4, f = macros.fatG * 9;
    final total = p + c + f;
    final parts = total <= 0 ? const <double>[] : [p / total, c / total, f / total];
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(14)),
      padding: EdgeInsets.all(size * 0.2),
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: Motion.reduced(context) ? 1 : 0, end: 1),
        duration: const Duration(milliseconds: 700),
        curve: Curves.easeOutCubic,
        builder: (context, t, _) => CustomPaint(
          painter: _DonutPainter(parts: parts, colors: [b.fill, b.accentTone, b.deepTone], track: g.track, t: t),
        ),
      ),
    );
  }
}

class _DonutPainter extends CustomPainter {
  _DonutPainter({required this.parts, required this.colors, required this.track, required this.t});
  final List<double> parts;
  final List<Color> colors;
  final Color track;
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    final stroke = size.width * 0.24;
    final rect = Rect.fromLTWH(stroke / 2, stroke / 2, size.width - stroke, size.height - stroke);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    canvas.drawArc(rect, 0, math.pi * 2, false, paint..color = track);
    const gap = 0.16;
    var start = -math.pi / 2;
    final sweepAll = math.pi * 2 * t;
    for (var i = 0; i < parts.length; i++) {
      final sweep = parts[i] * sweepAll;
      if (sweep > gap * 1.2) canvas.drawArc(rect, start + gap / 2, sweep - gap, false, paint..color = colors[i]);
      start += sweep;
    }
  }

  @override
  bool shouldRepaint(_DonutPainter old) => old.t != t || old.parts != parts || old.track != track || old.colors != colors;
}

/// "1/4 unidad (50 g)"; si la porción ya está en gramos ("100 g"), sin repetirlos.
String portionLabel(Portion p) {
  final l = p.label.trim();
  if (RegExp(r'^[\d.,]+\s*g$').hasMatch(l)) return l;
  return '$l (${decimal(p.grams)} g)';
}

/// Bajo "Comer": el nombre de la dieta y la meta, sin que se lea como "te faltan 1600 kcal".
/// Si el nombre ya trae las kcal ("Déficit 1600 kcal") se quitan para no repetirlas.
String dietSubtitle(Diet d) {
  final name = d.name.replaceAll(RegExp(r'\s*[\d.,]+\s*kcal\s*$', caseSensitive: false), '').trim();
  final goal = d.kcalTarget > 0 ? 'meta ${number(d.kcalTarget)} kcal al día' : null;
  final label = name.isEmpty ? null : (name.toLowerCase().startsWith('dieta') ? name : 'Dieta ${name[0].toLowerCase()}${name.substring(1)}');
  return [?label, ?goal].join(' · ');
}
