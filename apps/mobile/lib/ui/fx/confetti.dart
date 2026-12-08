import 'dart:math' as math;

import 'package:flutter/scheduler.dart';
import 'package:material_ui/material_ui.dart';

import 'motion.dart';

/// Dispara ráfagas de confeti en un [Confetti].
class ConfettiController extends ChangeNotifier {
  final List<_Burst> _pending = [];

  /// [origin] en fracciones de la pantalla (0–1). [count] papelitos.
  void burst({Offset origin = const Offset(0.5, 0.35), int count = 90, double power = 1}) {
    _pending.add(_Burst(origin, count, power));
    notifyListeners();
  }
}

class _Burst {
  _Burst(this.origin, this.count, this.power);
  final Offset origin;
  final int count;
  final double power;
}

class _Piece {
  _Piece({
    required this.p,
    required this.v,
    required this.color,
    required this.size,
    required this.spin,
    required this.shape,
    required this.flutter,
  });

  Offset p;
  Offset v;
  final Color color;
  final Size size;
  final double spin;
  final int shape;
  final double flutter;
  double angle = 0;
  double age = 0;
}

/// Capa de confeti encima de [child]; no bloquea toques.
class Confetti extends StatefulWidget {
  const Confetti({super.key, required this.controller, required this.colors, this.child});

  final ConfettiController controller;
  final List<Color> colors;
  final Widget? child;

  @override
  State<Confetti> createState() => _ConfettiState();
}

class _ConfettiState extends State<Confetti> with SingleTickerProviderStateMixin {
  final _pieces = <_Piece>[];
  final _rand = math.Random();
  late final Ticker _ticker = createTicker(_tick);
  Duration _last = Duration.zero;
  final _frame = ValueNotifier<int>(0);
  Size _size = Size.zero;

  static const _gold = [Color(0xffffd54f), Color(0xffffb300), Color(0xffffffff)];

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onBurst);
  }

  @override
  void didUpdateWidget(Confetti old) {
    super.didUpdateWidget(old);
    if (old.controller != widget.controller) {
      old.controller.removeListener(_onBurst);
      widget.controller.addListener(_onBurst);
    }
  }

  void _onBurst() {
    final bursts = List<_Burst>.of(widget.controller._pending);
    widget.controller._pending.clear();
    if (!mounted || Motion.reduced(context) || _size.isEmpty) return;
    final palette = [...widget.colors, ..._gold];
    for (final b in bursts) {
      final o = Offset(b.origin.dx * _size.width, b.origin.dy * _size.height);
      for (var i = 0; i < b.count; i++) {
        final angle = -math.pi / 2 + (_rand.nextDouble() - 0.5) * math.pi * 1.25;
        final speed = (380 + _rand.nextDouble() * 620) * b.power;
        _pieces.add(
          _Piece(
            p: o,
            v: Offset(math.cos(angle), math.sin(angle)) * speed,
            color: palette[_rand.nextInt(palette.length)],
            size: Size(6 + _rand.nextDouble() * 7, 9 + _rand.nextDouble() * 9),
            spin: (_rand.nextDouble() - 0.5) * 14,
            shape: _rand.nextInt(3),
            flutter: 2 + _rand.nextDouble() * 5,
          ),
        );
      }
    }
    if (!_ticker.isActive) {
      _last = Duration.zero;
      _ticker.start();
    }
  }

  void _tick(Duration elapsed) {
    final dt = ((elapsed - _last).inMicroseconds / 1e6).clamp(0.0, 1 / 30);
    _last = elapsed;
    for (final p in _pieces) {
      p.age += dt;
      // Aire: frena rápido y cae despacio, aleteando.
      p.v = Offset(p.v.dx * math.pow(0.12, dt) + math.sin(p.age * p.flutter) * 30 * dt, p.v.dy * math.pow(0.35, dt) + 900 * dt);
      p.p += p.v * dt;
      p.angle += p.spin * dt;
    }
    _pieces.removeWhere((p) => p.age > 3.2 || p.p.dy > _size.height + 40);
    if (_pieces.isEmpty) _ticker.stop();
    _frame.value++;
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onBurst);
    _ticker.dispose();
    _frame.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, box) {
          _size = box.biggest;
          return Stack(
            children: [
              if (widget.child != null) Positioned.fill(child: widget.child!),
              Positioned.fill(
                child: IgnorePointer(
                  child: RepaintBoundary(child: CustomPaint(painter: _ConfettiPainter(_pieces, _frame))),
                ),
              ),
            ],
          );
        },
      );
}

class _ConfettiPainter extends CustomPainter {
  _ConfettiPainter(this.pieces, Listenable frame) : super(repaint: frame);
  final List<_Piece> pieces;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint();
    for (final p in pieces) {
      final fade = p.age > 2.4 ? (1 - (p.age - 2.4) / 0.8).clamp(0.0, 1.0) : 1.0;
      paint.color = p.color.withValues(alpha: fade);
      canvas.save();
      canvas.translate(p.p.dx, p.p.dy);
      canvas.rotate(p.angle);
      // Simula el giro en 3D achicando un eje.
      canvas.scale(1, math.cos(p.age * p.flutter * 1.7).abs() * 0.8 + 0.2);
      switch (p.shape) {
        case 0:
          canvas.drawRect(Rect.fromCenter(center: Offset.zero, width: p.size.width, height: p.size.height), paint);
        case 1:
          canvas.drawCircle(Offset.zero, p.size.width / 2, paint);
        default:
          canvas.drawRRect(
            RRect.fromRectAndRadius(Rect.fromCenter(center: Offset.zero, width: p.size.width * 0.6, height: p.size.height * 1.3), const Radius.circular(3)),
            paint,
          );
      }
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) => false;
}
