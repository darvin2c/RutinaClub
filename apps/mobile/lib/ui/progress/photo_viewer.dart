import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../models/tracking.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/motion.dart';

/// Antes / ahora: las dos fotos una sobre otra y una manija que se arrastra para descubrir la
/// de ahora. Vibra al cruzar el centro.
class CompareSlider extends StatefulWidget {
  const CompareSlider({super.key, required this.before, required this.after, this.height = 300});
  final ProgressPhoto before;
  final ProgressPhoto after;
  final double height;

  @override
  State<CompareSlider> createState() => _CompareSliderState();
}

class _CompareSliderState extends State<CompareSlider> with SingleTickerProviderStateMixin {
  // Al aparecer la manija hace un pequeño vaivén para invitar a arrastrarla.
  late final _hint = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));
  double _x = 0.5;
  bool _touched = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!Motion.reduced(context) && !_touched && _hint.value == 0) {
      Future<void>.delayed(const Duration(milliseconds: 700), () {
        if (mounted && !_touched) _hint.forward();
      });
    }
  }

  @override
  void dispose() {
    _hint.dispose();
    super.dispose();
  }

  void _drag(double dx, double width) {
    final nx = (dx / width).clamp(0.04, 0.96);
    if ((nx - 0.5).sign != (_x - 0.5).sign) HapticFeedback.selectionClick();
    setState(() {
      _touched = true;
      _x = nx;
    });
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      label: 'Comparar foto del ${mediumDate(widget.before.date)} con la del ${mediumDate(widget.after.date)}',
      slider: true,
      value: '${(_x * 100).round()} %',
      child: ClipRRect(
        borderRadius: BorderRadius.circular(22),
        child: SizedBox(
          height: widget.height,
          child: LayoutBuilder(
            builder: (context, box) => GestureDetector(
              onHorizontalDragUpdate: (d) => _drag(d.localPosition.dx, box.maxWidth),
              onTapDown: (d) => _drag(d.localPosition.dx, box.maxWidth),
              child: AnimatedBuilder(
                animation: _hint,
                builder: (context, _) {
                  // Vaivén: 0.5 → 0.62 → 0.4 → 0.5.
                  final h = _hint.value;
                  final wobble = _touched
                      ? 0.0
                      : 0.12 * Curves.easeInOut.transform((h < 0.5 ? h * 2 : 2 - h * 2)) * (h < 0.5 ? 1 : -0.8);
                  final x = (_x + wobble) * box.maxWidth;
                  return Stack(
                    fit: StackFit.expand,
                    children: [
                      ApiImage(widget.after.url),
                      ClipRect(clipper: _LeftClip(x), child: ApiImage(widget.before.url)),
                      _Tag(text: 'Antes · ${shortDate(widget.before.date)}', left: true),
                      _Tag(text: 'Ahora · ${shortDate(widget.after.date)}', left: false),
                      Positioned(
                        left: x - 1.5,
                        top: 0,
                        bottom: 0,
                        child: Container(
                          width: 3,
                          decoration: BoxDecoration(
                            color: Colors.white,
                            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.3), blurRadius: 6)],
                          ),
                        ),
                      ),
                      Positioned(
                        left: x - 22,
                        top: widget.height / 2 - 22,
                        child: Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            gradient: b.heroGradient,
                            border: Border.all(color: Colors.white, width: 3),
                            boxShadow: [
                              BoxShadow(color: Colors.black.withValues(alpha: 0.3), blurRadius: 10, offset: const Offset(0, 3)),
                            ],
                          ),
                          child: Icon(Icons.compare_arrows_rounded, color: b.fillForeground, size: 22),
                        ),
                      ),
                    ],
                  );
                },
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _LeftClip extends CustomClipper<Rect> {
  _LeftClip(this.x);
  final double x;
  @override
  Rect getClip(Size size) => Rect.fromLTWH(0, 0, x, size.height);
  @override
  bool shouldReclip(_LeftClip old) => old.x != x;
}

class _Tag extends StatelessWidget {
  const _Tag({required this.text, required this.left});
  final String text;
  final bool left;

  @override
  Widget build(BuildContext context) => Positioned(
    top: 10,
    left: left ? 10 : null,
    right: left ? null : 10,
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(9)),
      child: Text(
        text,
        style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w800),
      ),
    ),
  );
}

/// Visor a pantalla completa: la foto vuela desde la miniatura (Hero), se pasa deslizando y se
/// cierra con la X o arrastrando hacia abajo.
Future<void> openPhotoViewer(BuildContext context, List<ProgressPhoto> photos, int index) {
  HapticFeedback.lightImpact();
  return Navigator.of(context, rootNavigator: true).push(
    PageRouteBuilder<void>(
      opaque: false,
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 380),
      reverseTransitionDuration: const Duration(milliseconds: 300),
      pageBuilder: (_, _, _) => _PhotoViewer(photos: photos, index: index),
      transitionsBuilder: (_, a, _, child) => FadeTransition(opacity: a, child: child),
    ),
  );
}

class _PhotoViewer extends StatefulWidget {
  const _PhotoViewer({required this.photos, required this.index});
  final List<ProgressPhoto> photos;
  final int index;

  @override
  State<_PhotoViewer> createState() => _PhotoViewerState();
}

class _PhotoViewerState extends State<_PhotoViewer> {
  late final _pages = PageController(initialPage: widget.index);
  late int _page = widget.index;
  double _drag = 0;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final fade = (1 - _drag.abs() / 300).clamp(0.3, 1.0);
    final p = widget.photos[_page];
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Material(
        color: Colors.black.withValues(alpha: 0.94 * fade),
        child: Stack(
          children: [
            GestureDetector(
              onVerticalDragUpdate: (d) => setState(() => _drag += d.delta.dy),
              onVerticalDragEnd: (d) {
                if (_drag.abs() > 120 || (d.primaryVelocity ?? 0).abs() > 900) {
                  Navigator.pop(context);
                } else {
                  setState(() => _drag = 0);
                }
              },
              child: Transform.translate(
                offset: Offset(0, _drag),
                child: PageView.builder(
                  controller: _pages,
                  itemCount: widget.photos.length,
                  onPageChanged: (i) {
                    HapticFeedback.selectionClick();
                    setState(() => _page = i);
                  },
                  itemBuilder: (context, i) => Center(
                    child: Hero(
                      tag: 'progress-photo-${widget.photos[i].url}',
                      child: InteractiveViewer(child: ApiImage(widget.photos[i].url, fit: BoxFit.contain)),
                    ),
                  ),
                ),
              ),
            ),
            SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 16, 0),
                child: Opacity(
                  opacity: fade,
                  child: Row(
                    children: [
                      Material(
                        color: Colors.white.withValues(alpha: 0.14),
                        shape: const CircleBorder(),
                        child: IconButton(
                          tooltip: 'Cerrar',
                          color: Colors.white,
                          onPressed: () => Navigator.pop(context),
                          icon: const Icon(Icons.close_rounded),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          weekdayDate(p.date),
                          style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800),
                        ),
                      ),
                      Text(
                        '${_page + 1} / ${widget.photos.length}',
                        style: TextStyle(color: Colors.white.withValues(alpha: 0.7), fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
