import 'dart:math' as math;

import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import 'brand_fx.dart';
import 'motion.dart';

/// Un punto del gráfico: su valor y la etiqueta corta del eje (fecha).
typedef TrendPoint = ({String label, double value});

/// Gráfico de tendencia propio: la curva (monótona, sin pasarse de los datos) se traza de
/// izquierda a derecha, el área se llena con un degradado de la marca, cada punto brota cuando la
/// línea lo alcanza y el último late. Al deslizar el dedo se marca el punto más cercano (con
/// vibración suave) y se avisa con [onSelect] para que la cifra grande lo muestre.
class TrendChart extends StatefulWidget {
  const TrendChart({
    super.key,
    required this.points,
    this.height = 190,
    this.format,
    this.onSelect,
    this.semanticLabel,
    this.memory,
  });

  /// Recuerda los puntos en la sesión ([Shown]): si ya se trazaron, al volver la curva está.
  final String? memory;

  final List<TrendPoint> points;
  final double height;

  /// Cómo se escribe un valor en el eje y en la burbuja (por defecto con un decimal).
  final String Function(double)? format;

  /// Punto elegido al deslizar, o null al soltar.
  final ValueChanged<int?>? onSelect;
  final String? semanticLabel;

  @override
  State<TrendChart> createState() => _TrendChartState();
}

class _TrendChartState extends State<TrendChart> with TickerProviderStateMixin {
  late final _draw = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500));
  late final _pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 1800));
  late final _pick = AnimationController(vsync: this, duration: const Duration(milliseconds: 220));
  int? _selected;
  int? _shown;

  /// Los valores, para compararlos con lo que ya se trazó.
  String get _key => widget.points.map((p) => p.value).join(',');

  @override
  void initState() {
    super.initState();
    if (widget.memory != null && Shown.swap(widget.memory!, _key) == _key) _draw.value = 1;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _draw.value = 1;
      _pulse.value = 0;
      _pulse.stop();
    } else {
      if (_draw.value == 0 && !_draw.isAnimating) {
        Shown.started();
        _draw.forward();
      }
      if (!_pulse.isAnimating) _pulse.repeat();
    }
  }

  @override
  void didUpdateWidget(TrendChart old) {
    super.didUpdateWidget(old);
    if (widget.memory != null) Shown.swap(widget.memory!, _key);
    // Llegó un punto nuevo (un check-in): se vuelve a trazar.
    if (!listEquals(old.points.map((p) => p.value).toList(), widget.points.map((p) => p.value).toList()) &&
        !Motion.reduced(context)) {
      Shown.started();
      _draw.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _draw.dispose();
    _pulse.dispose();
    _pick.dispose();
    super.dispose();
  }

  void _touch(Offset local, double width) {
    final n = widget.points.length;
    if (n == 0) return;
    final geo = _Geometry(widget.points, Size(width, widget.height));
    var best = 0;
    for (var i = 1; i < n; i++) {
      if ((geo.x(i) - local.dx).abs() < (geo.x(best) - local.dx).abs()) best = i;
    }
    if (best != _selected) {
      HapticFeedback.selectionClick();
      setState(() => _selected = _shown = best);
      _pick.forward();
      widget.onSelect?.call(best);
    }
  }

  void _release() {
    if (_selected == null) return;
    setState(() => _selected = null);
    _pick.reverse();
    widget.onSelect?.call(null);
  }

  @override
  Widget build(BuildContext context) {
    final b = BrandColors.read(context);
    final g = b.grays;
    final style = DefaultTextStyle.of(context).style;
    return Semantics(
      label: widget.semanticLabel,
      excludeSemantics: true,
      child: LayoutBuilder(
        builder: (context, box) => GestureDetector(
          behavior: HitTestBehavior.opaque,
          onHorizontalDragStart: (d) => _touch(d.localPosition, box.maxWidth),
          onHorizontalDragUpdate: (d) => _touch(d.localPosition, box.maxWidth),
          onHorizontalDragEnd: (_) => _release(),
          onHorizontalDragCancel: _release,
          onTapDown: (d) => _touch(d.localPosition, box.maxWidth),
          onTapUp: (_) => Future<void>.delayed(const Duration(milliseconds: 900), () {
            if (mounted) _release();
          }),
          child: RepaintBoundary(
            child: AnimatedBuilder(
              animation: Listenable.merge([_draw, _pulse, _pick]),
              builder: (context, _) => CustomPaint(
                size: Size(box.maxWidth, widget.height),
                painter: _TrendPainter(
                  points: widget.points,
                  t: Curves.easeInOutCubic.transform(_draw.value),
                  pulse: _pulse.value,
                  pick: Curves.easeOut.transform(_pick.value),
                  selected: _shown,
                  colors: b.ringColors,
                  fill: b.fill,
                  onFill: b.fillForeground,
                  card: g.card,
                  grid: b.dark ? Colors.white.withValues(alpha: 0.07) : g.border,
                  muted: g.mutedForeground,
                  ink: g.foreground,
                  font: style.fontFamily,
                  format: widget.format ?? (v) => v.toStringAsFixed(1),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Dónde cae cada punto: márgenes para el eje Y (a la derecha) y las fechas (abajo).
class _Geometry {
  _Geometry(this.points, this.size) {
    final values = points.map((p) => p.value);
    final lo = values.isEmpty ? 0.0 : values.reduce(math.min);
    final hi = values.isEmpty ? 1.0 : values.reduce(math.max);
    final pad = math.max((hi - lo) * 0.18, 0.6);
    minY = (lo - pad).floorToDouble();
    maxY = (hi + pad).ceilToDouble();
    if (maxY - minY < 2) maxY = minY + 2;
  }

  final List<TrendPoint> points;
  final Size size;
  late final double minY;
  late final double maxY;

  static const left = 10.0;
  static const right = 38.0;
  static const top = 34.0;
  static const bottom = 26.0;

  double get plotW => size.width - left - right;
  double get plotH => size.height - top - bottom;

  double x(int i) => points.length <= 1 ? left + plotW / 2 : left + plotW * i / (points.length - 1);
  double y(double v) => top + plotH * (1 - (v - minY) / (maxY - minY));
  Offset at(int i) => Offset(x(i), y(points[i].value));

  /// Curva monótona (Fritsch–Carlson): pasa por cada punto sin inventar picos.
  Path curve() {
    final n = points.length;
    final path = Path();
    if (n == 0) return path;
    final p = [for (var i = 0; i < n; i++) at(i)];
    path.moveTo(p[0].dx, p[0].dy);
    if (n == 1) return path;
    final d = [for (var i = 0; i < n - 1; i++) (p[i + 1].dy - p[i].dy) / (p[i + 1].dx - p[i].dx)];
    final m = List<double>.filled(n, 0);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (var i = 1; i < n - 1; i++) {
      m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    }
    for (var i = 0; i < n - 1; i++) {
      if (d[i] == 0) {
        m[i] = 0;
        m[i + 1] = 0;
        continue;
      }
      final a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) {
        final t = 3 / math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
    for (var i = 0; i < n - 1; i++) {
      final h = (p[i + 1].dx - p[i].dx) / 3;
      path.cubicTo(p[i].dx + h, p[i].dy + m[i] * h, p[i + 1].dx - h, p[i + 1].dy - m[i + 1] * h, p[i + 1].dx, p[i + 1].dy);
    }
    return path;
  }
}

class _TrendPainter extends CustomPainter {
  _TrendPainter({
    required this.points,
    required this.t,
    required this.pulse,
    required this.pick,
    required this.selected,
    required this.colors,
    required this.fill,
    required this.onFill,
    required this.card,
    required this.grid,
    required this.muted,
    required this.ink,
    required this.font,
    required this.format,
  });

  final List<TrendPoint> points;
  final double t;
  final double pulse;
  final double pick;
  final int? selected;
  final List<Color> colors;
  final Color fill;

  /// La letra sobre el color (blanca o grafito, según la paleta).
  final Color onFill;
  final Color card;
  final Color grid;
  final Color muted;
  final Color ink;
  final String? font;
  final String Function(double) format;

  TextPainter _text(String s, double size, Color color, {FontWeight weight = FontWeight.w600}) => TextPainter(
    text: TextSpan(
      text: s,
      style: TextStyle(
        fontSize: size,
        color: color,
        fontWeight: weight,
        fontFamily: font,
        fontFeatures: const [FontFeature.tabularFigures()],
      ),
    ),
    textDirection: TextDirection.ltr,
  )..layout();

  @override
  void paint(Canvas canvas, Size size) {
    if (points.isEmpty) return;
    final geo = _Geometry(points, size);
    final n = points.length;

    // Rejilla: tres líneas punteadas con su valor a la derecha.
    final gridPaint = Paint()
      ..color = grid
      ..strokeWidth = 1;
    for (var k = 0; k <= 2; k++) {
      final v = geo.minY + (geo.maxY - geo.minY) * k / 2;
      final y = geo.y(v);
      for (var x = _Geometry.left; x < size.width - _Geometry.right + 4; x += 7) {
        canvas.drawLine(Offset(x, y), Offset(math.min(x + 3, size.width - _Geometry.right + 4), y), gridPaint);
      }
      final tp = _text(format(v), 10.5, muted);
      tp.paint(canvas, Offset(size.width - tp.width, y - tp.height / 2));
    }

    // Fechas: la primera, la última y alguna en medio sin que choquen.
    final labelIdx = <int>{0, n - 1};
    if (n > 2) {
      final step = math.max(1, ((n - 1) / 3).round());
      for (var i = step; i < n - 1; i += step) {
        if (n - 1 - i >= step * 0.6) labelIdx.add(i);
      }
    }
    for (final i in labelIdx) {
      final tp = _text(
        points[i].label,
        10.5,
        i == selected ? ink : muted,
        weight: i == selected ? FontWeight.w800 : FontWeight.w600,
      );
      final x = (geo.x(i) - tp.width / 2).clamp(0.0, size.width - _Geometry.right - tp.width + 8);
      tp.paint(canvas, Offset(x, size.height - tp.height));
    }

    // La curva que se traza.
    final full = geo.curve();
    final shader = LinearGradient(colors: colors).createShader(Rect.fromLTWH(_Geometry.left, 0, geo.plotW, size.height));
    Path drawn;
    Offset head;
    if (n == 1) {
      drawn = Path();
      head = geo.at(0);
    } else {
      final metric = full.computeMetrics().first;
      final len = metric.length * t;
      drawn = metric.extractPath(0, len);
      head = metric.getTangentForOffset(len)?.position ?? geo.at(0);

      // Área bajo la curva hasta la punta.
      final area = Path.from(drawn)
        ..lineTo(head.dx, _Geometry.top + geo.plotH)
        ..lineTo(geo.x(0), _Geometry.top + geo.plotH)
        ..close();
      // El relleno crece con la línea: se aclara hacia la punta (sin borde vertical) y gana
      // opacidad a medida que se traza, así nunca se ve como una columna.
      final areaBounds = Rect.fromLTRB(geo.x(0), _Geometry.top, head.dx + 1, _Geometry.top + geo.plotH);
      canvas.saveLayer(areaBounds.inflate(2), Paint());
      canvas.drawPath(
        area,
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [fill.withValues(alpha: 0.26 * Curves.easeIn.transform(t)), fill.withValues(alpha: 0.0)],
          ).createShader(Rect.fromLTWH(0, _Geometry.top, size.width, geo.plotH)),
      );
      final feather = (geo.plotW * 0.35 * (1 - t)).clamp(1.0, double.infinity);
      canvas.drawRect(
        areaBounds.inflate(2),
        Paint()
          ..blendMode = BlendMode.dstIn
          ..shader = LinearGradient(
            colors: const [Color(0xff000000), Color(0xff000000), Color(0x00000000)],
            stops: [0, ((areaBounds.width - feather) / areaBounds.width).clamp(0.0, 1.0), 1],
          ).createShader(areaBounds),
      );
      canvas.restore();
      // Brillo bajo la línea y la línea.
      canvas.drawPath(
        drawn,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 7
          ..strokeCap = StrokeCap.round
          ..color = fill.withValues(alpha: 0.22)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6),
      );
      canvas.drawPath(
        drawn,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3.5
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round
          ..shader = shader,
      );
    }

    // Puntos: brotan cuando la línea los alcanza.
    for (var i = 0; i < n; i++) {
      final reach = n == 1 ? t : ((t - i / (n - 1)) * (n - 1) * 1.4 + 1).clamp(0.0, 1.0);
      if (reach <= 0) continue;
      final pop = Curves.easeOutBack.transform(reach);
      final c = geo.at(i);
      final last = i == n - 1;
      final r = (last ? 6.5 : 4.0) * pop;
      if (last && t >= 1) {
        // La punta late: un halo que crece y se apaga.
        canvas.drawCircle(c, 6.5 + 14 * pulse, Paint()..color = fill.withValues(alpha: 0.28 * (1 - pulse)));
      }
      canvas.drawCircle(c, r + 2.5 * pop, Paint()..color = card);
      canvas.drawCircle(c, r, Paint()..color = Color.lerp(colors.first, colors.last, n == 1 ? 1 : i / (n - 1))!);
      if (last) canvas.drawCircle(c - Offset(r * 0.3, r * 0.3), r * 0.28, Paint()..color = Colors.white.withValues(alpha: 0.85));
    }

    // Punto elegido con el dedo: guía vertical y burbuja con el valor.
    final s = selected;
    if (s != null && s < n && pick > 0) {
      final c = geo.at(s);
      final guide = Paint()
        ..color = fill.withValues(alpha: 0.5 * pick)
        ..strokeWidth = 1.5;
      for (var y = _Geometry.top - 6; y < _Geometry.top + geo.plotH; y += 6) {
        canvas.drawLine(Offset(c.dx, y), Offset(c.dx, y + 3), guide);
      }
      canvas.drawCircle(c, 9 * pick, Paint()..color = fill.withValues(alpha: 0.22));
      canvas.drawCircle(c, 5.5, Paint()..color = card);
      canvas.drawCircle(c, 4, Paint()..color = fill);
      final tp = _text(format(points[s].value), 12.5, onFill, weight: FontWeight.w800);
      final w = tp.width + 18, h = tp.height + 10;
      final bx = (c.dx - w / 2).clamp(0.0, size.width - w);
      final by = math.max(0.0, c.dy - h - 14);
      final rr = RRect.fromRectAndRadius(Rect.fromLTWH(bx, by + (1 - pick) * 6, w, h), const Radius.circular(10));
      canvas.drawRRect(
        rr.shift(const Offset(0, 3)),
        Paint()
          ..color = fill.withValues(alpha: 0.25 * pick)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6),
      );
      // Bajo letra blanca, el color un poco más hondo; bajo grafito, el color tal cual (oscurecerlo bajaría el contraste).
      final bubble = onFill.computeLuminance() > 0.5 ? Color.lerp(fill, Colors.black, 0.15)! : fill;
      canvas.drawRRect(rr, Paint()..color = bubble.withValues(alpha: pick));
      tp.paint(canvas, Offset(bx + 9, by + 5 + (1 - pick) * 6));
    }
  }

  @override
  bool shouldRepaint(_TrendPainter o) =>
      o.t != t ||
      o.pulse != pulse ||
      o.pick != pick ||
      o.selected != selected ||
      o.points != points ||
      o.fill != fill ||
      o.card != card ||
      o.grid != grid ||
      !listEquals(o.colors, colors);
}
