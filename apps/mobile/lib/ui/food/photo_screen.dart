import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:clock/clock.dart' as time;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/diet.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/confetti.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../fx/rolling_number.dart';
import 'food_tab.dart';
import 'nutrition.dart';

typedef PickImage = Future<UploadImage?> Function(ImageSource source);

/// Cámara o galería. En pruebas se reemplaza.
final pickImageProvider = Provider<PickImage>(
  (ref) => (source) async {
    final file = await ImagePicker().pickImage(source: source, maxWidth: 1568, maxHeight: 1568, imageQuality: 85);
    if (file == null) return null;
    return UploadImage(bytes: await file.readAsBytes(), filename: file.name);
  },
);

const _night = Color(0xff0b0b10);
const _white = Colors.white;

/// Noche teñida con la marca (de arriba abajo).
List<Color> _pageColors(BrandColors b) => [Color.lerp(_night, b.deepTone, 0.6)!, Color.lerp(_night, b.fill, 0.12)!, _night];

/// El color del fondo de la pantalla a la altura [t] (0 arriba, 1 abajo).
Color _pageColor(BrandColors b, double t) {
  final c = _pageColors(b);
  final x = t.clamp(0.0, 1.0);
  return x <= 0.45 ? Color.lerp(c[0], c[1], x / 0.45)! : Color.lerp(c[1], c[2], (x - 0.45) / 0.55)!;
}

enum _Stage { pick, analyzing, result, confirming, done }

/// Foto del plato: un momento de foco, oscuro como una cámara. Visor → escaneo con barrido de
/// luz → cajas que se dibujan y la hoja del resultado que sube con resorte → registrado.
class PhotoScreen extends ConsumerStatefulWidget {
  const PhotoScreen({super.key});

  @override
  ConsumerState<PhotoScreen> createState() => _PhotoScreenState();
}

class _PhotoScreenState extends ConsumerState<PhotoScreen> {
  _Stage _stage = _Stage.pick;
  String? _meal;
  UploadImage? _image;
  Size? _imageSize;
  PhotoAnalysis? _analysis;
  Candidate? _choice;
  PortionOption? _portion;
  PhotoConfirmation? _confirmation;
  String? _error;
  final Map<String, Food?> _foods = {};

  Future<void> _pick(ImageSource source) async {
    final image = await ref.read(pickImageProvider)(source);
    if (image == null) return;
    HapticFeedback.mediumImpact();
    setState(() {
      _image = image;
      _stage = _Stage.analyzing;
      _error = null;
    });
    _imageSize = null;
    _sizeOf(image.bytes).then((size) {
      if (mounted && identical(_image, image)) setState(() => _imageSize = size);
    });
    try {
      final a = await ref.read(servicesProvider).food.analyzePhoto(image, _meal!);
      final suggested = a.portionOptions.where((o) => o.factor == a.suggestedFactor).firstOrNull ?? a.portionOptions.firstOrNull;
      if (!mounted) return;
      HapticFeedback.lightImpact();
      setState(() {
        _analysis = a;
        _choice = a.candidates.firstOrNull;
        _portion = suggested;
        _stage = _Stage.result;
      });
      if (_choice != null) _loadFood(_choice!);
    } catch (e) {
      final err = ApiException.from(e);
      if (!mounted) return;
      HapticFeedback.heavyImpact();
      setState(() {
        _error = err.message;
        _stage = _Stage.pick;
      });
    }
  }

  static Future<Size?> _sizeOf(Uint8List bytes) async {
    try {
      final codec = await ui.instantiateImageCodec(bytes);
      final frame = await codec.getNextFrame();
      return Size(frame.image.width.toDouble(), frame.image.height.toDouble());
    } catch (_) {
      return null;
    }
  }

  /// La tabla del alimento elegido, para mostrar kcal y macros antes de confirmar.
  Future<void> _loadFood(Candidate c) async {
    if (_foods.containsKey(c.foodId)) return;
    _foods[c.foodId] = null;
    try {
      final found = await ref.read(servicesProvider).food.searchFoods(c.name, limit: 10);
      final f = found.where((f) => f.id == c.foodId).firstOrNull;
      if (mounted) setState(() => _foods[c.foodId] = f);
    } catch (_) {
      // Sin la vista previa igual se puede confirmar: la API calcula con la tabla.
    }
  }

  Future<void> _searchOther() async {
    final food = await showModalBottomSheet<Food>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(32))),
      builder: (context) => Padding(
        padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 8),
        child: SizedBox(
          height: MediaQuery.sizeOf(context).height * 0.75,
          child: FoodSearch(onPick: (f) => Navigator.pop(context, f)),
        ),
      ),
    );
    if (food == null) return;
    setState(() {
      _foods[food.id] = food;
      _choice = Candidate(foodId: food.id, name: food.name, confidence: 1);
    });
  }

  Future<void> _confirm() async {
    final a = _analysis!;
    setState(() {
      _stage = _Stage.confirming;
      _error = null;
    });
    try {
      final c = await ref
          .read(servicesProvider)
          .food
          .confirmPhoto(a.id, foodId: _choice!.foodId, portionFactor: _portion?.factor ?? a.suggestedFactor, mealName: _meal!);
      ref.invalidate(foodDayProvider(ref.read(todayProvider)));
      if (!mounted) return;
      setState(() {
        _confirmation = c;
        _stage = _Stage.done;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = ApiException.from(e).message;
        _stage = _Stage.result;
      });
    }
  }

  void _again() => setState(() {
    _stage = _Stage.pick;
    _analysis = null;
    _image = null;
    _confirmation = null;
    _error = null;
  });

  void _close() => context.canPop() ? context.pop() : context.go('/comer');

  @override
  Widget build(BuildContext context) {
    final diet = ref.watch(planProvider).value?.diet;
    _meal ??= mealForNow(diet, time.clock.now());
    final inactive = ref.watch(activeMembershipProvider)?.inactive ?? false;
    final b = context.brand;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: _night,
        body: Stack(
          children: [
            // Noche teñida con la marca, con un halo arriba.
            Positioned.fill(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: _pageColors(b),
                    stops: const [0, 0.45, 1],
                  ),
                ),
              ),
            ),
            SafeArea(
              bottom: false,
              child: Column(
                children: [
                  _TopBar(onClose: _close),
                  Expanded(
                    // Fundido sin cruce: la etapa anterior se va antes de que entre la siguiente (con
                    // un fundido cruzado "Mirando tu plato…" quedaba encima del resultado).
                    child: Swap(
                      duration: const Duration(milliseconds: 460),
                      axis: null,
                      alignment: Alignment.center,
                      child: switch (_stage) {
                        _Stage.pick => _PickView(
                          key: const ValueKey('pick'),
                          meals: mealNames(diet),
                          meal: _meal!,
                          onMeal: (m) => setState(() => _meal = m),
                          error: _error,
                          inactive: inactive,
                          onPick: _pick,
                        ),
                        _Stage.analyzing => _ScanView(key: const ValueKey('scan'), image: _image!, size: _imageSize),
                        _Stage.result || _Stage.confirming => _resultView(),
                        _Stage.done => _DoneView(
                          key: const ValueKey('done'),
                          confirmation: _confirmation!,
                          onDone: _close,
                          onAgain: _again,
                        ),
                      },
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  double get _photoRatio {
    final size = _imageSize;
    final r = size == null || size.height == 0 ? 4 / 3 : size.width / size.height;
    return r.clamp(0.75, 1.6);
  }

  Widget _resultView() {
    final a = _analysis!;
    final g = context.grays;
    final b = context.brand;
    final choice = _choice;
    final food = choice == null ? null : _foods[choice.foodId];
    final grams = _portion?.grams;
    final macros = food != null && grams != null ? food.forGrams(grams) : null;
    final busy = _stage == _Stage.confirming;
    final bottom = MediaQuery.paddingOf(context).bottom;
    if (!a.hasFood) {
      return _PhotoScroll(
        key: const ValueKey('nofood'),
        photo: (_) => _PhotoWithBoxes(image: _image!, size: _imageSize, components: const []),
        ratio: _photoRatio,
        bottom: 24 + bottom,
        children: [
          _ResultSheet(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('No vemos comida', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.5)),
                const SizedBox(height: 6),
                const Muted('Prueba otra vez con el plato completo a la vista, desde arriba y con buena luz.', size: 14),
                const SizedBox(height: 18),
                BrandButton(
                  icon: Icons.photo_camera_rounded,
                  label: 'Tomar otra foto',
                  onTap: () => setState(() => _stage = _Stage.pick),
                ),
              ],
            ),
          ),
        ],
      );
    }
    return _PhotoScroll(
      key: const Key('photo-result'),
      photo: (labels) => _PhotoWithBoxes(image: _image!, size: _imageSize, components: a.components, labels: labels),
      ratio: _photoRatio,
      bottom: 24 + bottom,
      children: [
        _ResultSheet(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (a.simulated)
                const Padding(
                  padding: EdgeInsets.only(bottom: 12),
                  child: Notice(
                    key: Key('demo-mode'),
                    icon: Icons.science_outlined,
                    text: 'Modo demostración: el resultado es de prueba.',
                  ),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Swap(
                      child: Text(
                        choice?.name ?? 'Elige el plato',
                        key: ValueKey(choice?.foodId),
                        style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.8, height: 1.15),
                      ),
                    ),
                  ),
                  if (choice != null && choice.confidence < 1) ...[
                    const SizedBox(width: 10),
                    _Confidence(value: choice.confidence),
                  ],
                ],
              ),
              const SizedBox(height: 18),
              Text('¿ES OTRO?', style: _label(g)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final c in a.candidates)
                    Pill(
                      label: c.name,
                      selected: c.foodId == choice?.foodId,
                      onTap: () {
                        HapticFeedback.selectionClick();
                        setState(() => _choice = c);
                        _loadFood(c);
                      },
                    ),
                  if (choice != null && !a.candidates.any((c) => c.foodId == choice.foodId))
                    Pill(label: choice.name, selected: true, onTap: () {}),
                  Pill(
                    key: const Key('photo-search-other'),
                    label: 'Buscar otro',
                    selected: false,
                    leading: const Icon(Icons.search_rounded),
                    onTap: _searchOther,
                  ),
                ],
              ),
              const SizedBox(height: 18),
              Text('¿CUÁNTO COMISTE?', style: _label(g)),
              const SizedBox(height: 8),
              ChoiceRow<PortionOption>(
                options: a.portionOptions,
                selected: _portion,
                label: (o) => '${o.label} · ${decimal(o.grams)} g',
                onSelect: (o) => setState(() => _portion = o),
              ),
              const SizedBox(height: 18),
              AnimatedSize(
                duration: const Duration(milliseconds: 360),
                curve: Curves.easeOutCubic,
                child: macros == null
                    ? const SizedBox(width: double.infinity)
                    : Container(
                        padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 8),
                        decoration: BoxDecoration(
                          color: b.soft.withValues(alpha: b.dark ? 0.5 : 0.75),
                          borderRadius: BorderRadius.circular(22),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              flex: 4,
                              child: Column(
                                children: [
                                  RollingNumber(
                                    number(macros.kcal),
                                    key: const Key('photo-kcal'),
                                    style: TextStyle(
                                      fontSize: 36,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: -1.2,
                                      color: b.softForeground,
                                    ),
                                  ),
                                  Text(
                                    'kcal',
                                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: b.softForeground),
                                  ),
                                ],
                              ),
                            ),
                            for (final m in [('Proteína', macros.proteinG), ('Carbos', macros.carbsG), ('Grasas', macros.fatG)])
                              Expanded(
                                flex: 3,
                                child: Column(
                                  children: [
                                    RollingNumber(
                                      '${decimal(m.$2)} g',
                                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                                    ),
                                    const SizedBox(height: 2),
                                    Muted(m.$1, size: 11),
                                  ],
                                ),
                              ),
                          ],
                        ),
                      ),
              ),
              const SizedBox(height: 12),
              const Muted(
                'Valores estimados con las Tablas Peruanas de Composición de Alimentos (INS/CENAN). Confírmalos antes de registrar.',
                size: 11,
              ),
              const SizedBox(height: 2),
              Muted(a.remainingToday == 1 ? 'Te queda 1 foto hoy.' : 'Te quedan ${a.remainingToday} fotos hoy.', size: 11),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
              ],
              const SizedBox(height: 18),
              BrandButton(
                key: const Key('photo-confirm'),
                icon: Icons.check_rounded,
                label: 'Registrar en $_meal',
                busy: busy,
                onTap: choice == null ? null : _confirm,
              ),
            ],
          ),
        ),
      ],
    );
  }

  static TextStyle _label(Grays g) =>
      TextStyle(fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1.2, color: g.mutedForeground);
}

class _TopBar extends StatelessWidget {
  const _TopBar({required this.onClose});
  static const height = 56.0;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(8, 4, 16, 4),
    child: Row(
      children: [
        Material(
          color: _white.withValues(alpha: 0.12),
          shape: const CircleBorder(),
          child: IconButton(tooltip: 'Cerrar', color: _white, onPressed: onClose, icon: const Icon(Icons.close_rounded)),
        ),
        const SizedBox(width: 12),
        const Expanded(
          child: Text(
            'Foto del plato',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: _white, letterSpacing: -0.3),
          ),
        ),
      ],
    ),
  );
}

/// Visor: marco con esquinas que respiran, la comida a elegir y el disparador.
class _PickView extends StatelessWidget {
  const _PickView({
    super.key,
    required this.meals,
    required this.meal,
    required this.onMeal,
    required this.error,
    required this.inactive,
    required this.onPick,
  });
  final List<String> meals;
  final String meal;
  final ValueChanged<String> onMeal;
  final String? error;
  final bool inactive;
  final ValueChanged<ImageSource> onPick;

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    return LayoutBuilder(
      builder: (context, box) {
        final frame = math.min(box.maxWidth * 0.62, box.maxHeight * 0.36);
        return SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(20, 8, 20, 20 + bottom),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: box.maxHeight - 28 - bottom),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  children: [
                    const SizedBox(height: 12),
                    Entrance(index: 0, child: _Viewfinder(size: frame)),
                    const SizedBox(height: 18),
                    Entrance(
                      index: 1,
                      child: Text(
                        'Desde arriba, con todo el plato a la vista',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: _white.withValues(alpha: 0.85)),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Entrance(
                      index: 2,
                      child: Text(
                        'Tú confirmas el plato y la porción antes de registrar.',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: _white.withValues(alpha: 0.55)),
                      ),
                    ),
                  ],
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SizedBox(height: 22),
                    Entrance(
                      index: 3,
                      child: Text(
                        '¿QUÉ COMIDA ES?',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 1.4,
                          color: _white.withValues(alpha: 0.6),
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    Entrance(
                      index: 4,
                      child: Center(
                        child: PillChoice<String>(
                          options: meals,
                          selected: meal,
                          label: (m) => m,
                          onSelect: onMeal,
                          onDark: true,
                          alignment: WrapAlignment.center,
                        ),
                      ),
                    ),
                    const SizedBox(height: 18),
                    AnimatedSize(
                      duration: const Duration(milliseconds: 300),
                      child: error == null
                          ? const SizedBox(width: double.infinity)
                          : Padding(
                              padding: const EdgeInsets.only(bottom: 14),
                              child: Notice(
                                key: const Key('photo-error'),
                                text: error!,
                                kind: NoticeKind.danger,
                                icon: Icons.error_outline_rounded,
                              ),
                            ),
                    ),
                    if (inactive)
                      const Notice(text: 'Tu membresía está inactiva: no puedes registrar comidas.')
                    else
                      Entrance(
                        index: 5,
                        child: Row(
                          children: [
                            Expanded(
                              child: Align(
                                alignment: Alignment.centerLeft,
                                child: _GlassAction(
                                  key: const Key('photo-gallery'),
                                  icon: Icons.photo_library_rounded,
                                  label: 'Galería',
                                  onTap: () => onPick(ImageSource.gallery),
                                ),
                              ),
                            ),
                            _Shutter(key: const Key('photo-camera'), onTap: () => onPick(ImageSource.camera)),
                            const Expanded(child: SizedBox()),
                          ],
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _Viewfinder extends StatefulWidget {
  const _Viewfinder({required this.size});
  final double size;

  @override
  State<_Viewfinder> createState() => _ViewfinderState();
}

class _ViewfinderState extends State<_Viewfinder> with SingleTickerProviderStateMixin {
  late final _t = AnimationController(vsync: this, duration: const Duration(milliseconds: 2400));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _t.value = 0.5;
    } else if (!_t.isAnimating) {
      _t.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final s = widget.size;
    return SizedBox.square(
      dimension: s,
      child: AnimatedBuilder(
        animation: _t,
        builder: (context, _) {
          final k = Curves.easeInOut.transform(_t.value);
          return Stack(
            alignment: Alignment.center,
            children: [
              // Halo de la marca que respira detrás del plato.
              Container(
                width: s * (0.78 + 0.08 * k),
                height: s * (0.78 + 0.08 * k),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      b.fill.withValues(alpha: 0.32 + 0.12 * k),
                      b.fill.withValues(alpha: 0),
                    ],
                  ),
                ),
              ),
              // El plato: aro blanco translúcido con el ícono de cubiertos.
              Container(
                width: s * 0.5,
                height: s * 0.5,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: _white.withValues(alpha: 0.06),
                  border: Border.all(color: _white.withValues(alpha: 0.22), width: 2),
                ),
                child: Icon(Icons.restaurant_rounded, color: _white.withValues(alpha: 0.85), size: s * 0.17),
              ),
              CustomPaint(
                size: Size.square(s * (0.96 + 0.04 * k)),
                painter: _CornersPainter(color: _white, inset: 0),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Las cuatro esquinas de un visor de cámara.
class _CornersPainter extends CustomPainter {
  _CornersPainter({required this.color, required this.inset, this.radius = 26, this.length = 34, this.stroke = 4});
  final Color color;
  final double inset;
  final double radius;
  final double length;
  final double stroke;

  @override
  void paint(Canvas canvas, Size size) {
    final r = Rect.fromLTWH(inset, inset, size.width - inset * 2, size.height - inset * 2).deflate(stroke / 2);
    final p = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    final rr = radius;
    final l = length;
    for (final (corner, dx, dy) in [
      (r.topLeft, 1.0, 1.0),
      (r.topRight, -1.0, 1.0),
      (r.bottomLeft, 1.0, -1.0),
      (r.bottomRight, -1.0, -1.0),
    ]) {
      final path = Path()
        ..moveTo(corner.dx, corner.dy + dy * (rr + l))
        ..lineTo(corner.dx, corner.dy + dy * rr)
        ..arcToPoint(Offset(corner.dx + dx * rr, corner.dy), radius: Radius.circular(rr), clockwise: dx * dy > 0)
        ..lineTo(corner.dx + dx * (rr + l), corner.dy);
      canvas.drawPath(path, p);
    }
  }

  @override
  bool shouldRepaint(_CornersPainter old) => old.color != color || old.inset != inset;
}

/// Disparador: aro blanco con el degradado de la marca adentro.
class _Shutter extends StatelessWidget {
  const _Shutter({super.key, required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      button: true,
      label: 'Tomar foto',
      onTap: onTap, // excludeSemantics se lleva el del Pressable
      excludeSemantics: true,
      child: Pressable(
        scale: 0.9,
        onTap: onTap,
        child: Container(
          width: 86,
          height: 86,
          padding: const EdgeInsets.all(6),
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: _white, width: 4),
            boxShadow: [BoxShadow(color: b.glow, blurRadius: 30)],
          ),
          child: Container(
            decoration: BoxDecoration(shape: BoxShape.circle, gradient: b.heroGradient),
            child: Icon(Icons.photo_camera_rounded, color: b.fillForeground, size: 30),
          ),
        ),
      ),
    );
  }
}

class _GlassAction extends StatelessWidget {
  const _GlassAction({super.key, required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label,
    onTap: onTap, // excludeSemantics se lleva el del Pressable
    excludeSemantics: true,
    child: Pressable(
      onTap: onTap,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 56,
            height: 56,
            decoration: BoxDecoration(
              color: _white.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: _white.withValues(alpha: 0.16)),
            ),
            child: Icon(icon, color: _white),
          ),
          const SizedBox(height: 6),
          Text(
            label,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: _white.withValues(alpha: 0.8)),
          ),
        ],
      ),
    ),
  );
}

/// La foto mientras se analiza: barrido de luz de arriba abajo sobre una rejilla de puntos.
class _ScanView extends StatefulWidget {
  const _ScanView({super.key, required this.image, required this.size});
  final UploadImage image;
  final Size? size;

  @override
  State<_ScanView> createState() => _ScanViewState();
}

class _ScanViewState extends State<_ScanView> with SingleTickerProviderStateMixin {
  late final _sweep = AnimationController(vsync: this, duration: const Duration(milliseconds: 1700));
  Timer? _msgTimer;
  int _msg = 0;
  static const _messages = [
    'Mirando tu plato…',
    'Buscando los ingredientes…',
    'Midiendo la porción…',
    'Consultando la tabla peruana…',
  ];

  @override
  void initState() {
    super.initState();
    _msgTimer = Timer.periodic(const Duration(milliseconds: 1600), (_) {
      if (mounted) setState(() => _msg = (_msg + 1) % _messages.length);
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _sweep.value = 0.5;
    } else if (!_sweep.isAnimating) {
      _sweep.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _sweep.dispose();
    _msgTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final ratio = widget.size == null || widget.size!.height == 0
        ? 3 / 4
        : (widget.size!.width / widget.size!.height).clamp(0.6, 1.6);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Flexible(
            child: AspectRatio(
              aspectRatio: ratio,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(30),
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Image.memory(widget.image.bytes, fit: BoxFit.cover, gaplessPlayback: true),
                    // Un velo oscuro que deja ver la comida pero hace brillar el barrido.
                    ColoredBox(color: _night.withValues(alpha: 0.28)),
                    AnimatedBuilder(
                      animation: _sweep,
                      builder: (context, _) => CustomPaint(
                        painter: _ScanPainter(
                          t: Curves.easeInOut.transform(_sweep.value),
                          color: Color.lerp(b.lightTone, _white, 0.35)!,
                        ),
                      ),
                    ),
                    CustomPaint(painter: _CornersPainter(color: _white, inset: 14, radius: 18, length: 26, stroke: 3.5)),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 26),
          SizedBox(
            height: 26,
            child: Swap(
              alignment: Alignment.center,
              child: Text(
                _messages[_msg],
                key: ValueKey(_msg),
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: _white, letterSpacing: -0.3),
              ),
            ),
          ),
          const SizedBox(height: 12),
          PulseDots(color: _white.withValues(alpha: 0.8)),
          SizedBox(height: 40 + MediaQuery.paddingOf(context).bottom),
        ],
      ),
    );
  }
}

class _ScanPainter extends CustomPainter {
  _ScanPainter({required this.t, required this.color});
  final double t;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final y = size.height * t;
    // Rejilla de puntos que se enciende cerca de la línea.
    const step = 22.0;
    final dot = Paint();
    for (var yy = step / 2; yy < size.height; yy += step) {
      final near = (1 - ((yy - y).abs() / (size.height * 0.28))).clamp(0.0, 1.0);
      dot.color = color.withValues(alpha: 0.10 + 0.55 * near);
      for (var xx = step / 2; xx < size.width; xx += step) {
        canvas.drawCircle(Offset(xx, yy), 1.3 + near, dot);
      }
    }
    // Estela de luz detrás de la línea.
    final band = Rect.fromLTWH(0, y - size.height * 0.22, size.width, size.height * 0.22);
    canvas.drawRect(
      band,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [color.withValues(alpha: 0), color.withValues(alpha: 0.32)],
        ).createShader(band),
    );
    // La línea brillante.
    canvas.drawRect(
      Rect.fromLTWH(0, y - 1.5, size.width, 3),
      Paint()
        ..color = _white
        ..maskFilter = const MaskFilter.blur(BlurStyle.solid, 6),
    );
  }

  @override
  bool shouldRepaint(_ScanPainter old) => old.t != t || old.color != color;
}

/// La tarjeta del resultado: sube desde abajo con resorte.
class _ResultSheet extends StatelessWidget {
  const _ResultSheet({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final card = Container(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 20),
      decoration: BoxDecoration(
        color: g.card,
        borderRadius: BorderRadius.circular(32),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.35), blurRadius: 40, offset: const Offset(0, -6))],
      ),
      child: child,
    );
    if (Motion.reduced(context)) return card;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 1000),
      curve: Motion.bouncyCurve,
      builder: (context, v, child) => Transform.translate(
        offset: Offset(0, (1 - v) * 220),
        child: Opacity(opacity: v.clamp(0.0, 1.0), child: child),
      ),
      child: card,
    );
  }
}

class _Confidence extends StatelessWidget {
  const _Confidence({required this.value});
  final double value;

  @override
  Widget build(BuildContext context) {
    final pct = (value * 100).round();
    final (label, color) = value >= 0.8
        ? ('Seguro', const Color(0xff0b8a4a))
        : value >= 0.5
        ? ('Probable', const Color(0xffb26a00))
        : ('Revisa', const Color(0xffc62828));
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 6),
          Text(
            '$label · $pct %',
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: color),
          ),
        ],
      ),
    );
  }
}

/// La foto con las cajas de lo detectado (coordenadas 0..1): cada caja se dibuja con su trazo,
/// una tras otra, y su etiqueta aparece al cerrarse.
class _PhotoWithBoxes extends StatefulWidget {
  const _PhotoWithBoxes({required this.image, required this.size, required this.components, this.labels = 1});
  final UploadImage image;

  /// Cuánto se ven las etiquetas (0..1): con la foto achicada se apagan para no amontonarse.
  final double labels;
  final Size? size;
  final List<DetectedComponent> components;

  @override
  State<_PhotoWithBoxes> createState() => _PhotoWithBoxesState();
}

class _PhotoWithBoxesState extends State<_PhotoWithBoxes> with SingleTickerProviderStateMixin {
  late final _draw = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _draw.value = 1;
    } else if (_draw.value == 0 && !_draw.isAnimating) {
      _draw.forward();
    }
  }

  @override
  void dispose() {
    _draw.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final size = widget.size;
    final ratio = size == null || size.height == 0 ? 4 / 3 : size.width / size.height;
    final boxes = widget.components.where((c) => c.box != null).toList();
    final n = boxes.length;
    double progress(int i) {
      if (n == 0) return 1;
      final start = i / n * 0.55;
      return ((_draw.value - start) / 0.45).clamp(0.0, 1.0);
    }

    return ClipRRect(
      borderRadius: BorderRadius.circular(30),
      child: AspectRatio(
        aspectRatio: ratio.clamp(0.75, 1.6),
        child: LayoutBuilder(
          builder: (context, box) {
            final w = box.maxWidth;
            final h = box.maxHeight;
            // Cada caja recortada al borde de la foto (la IA a veces la pasa del borde).
            final bounds = Rect.fromLTWH(2, 2, w - 4, h - 4);
            final rects = [
              for (final c in boxes)
                Rect.fromLTRB(c.box!.left * w, c.box!.top * h, c.box!.right * w, c.box!.bottom * h).intersect(bounds),
            ];
            final labels = _placeLabels(
              boxes,
              rects,
              Size(w, h),
              DefaultTextStyle.of(context).style.merge(_labelStyle),
              MediaQuery.textScalerOf(context),
            );
            return AnimatedBuilder(
              animation: _draw,
              builder: (context, _) => Stack(
                fit: StackFit.expand,
                children: [
                  Image.memory(widget.image.bytes, fit: BoxFit.cover, gaplessPlayback: true),
                  ColoredBox(color: _night.withValues(alpha: 0.12)),
                  for (var i = 0; i < n; i++)
                    Positioned.fromRect(
                      key: Key('box-${boxes[i].name}'),
                      rect: rects[i],
                      child: CustomPaint(
                        painter: _BoxPainter(progress: progress(i), glow: b.lightTone),
                      ),
                    ),
                  // Las etiquetas van encima de todas las cajas y nunca se tapan entre sí.
                  for (var i = 0; i < n; i++)
                    if (widget.labels > 0)
                      Positioned(
                        left: labels[i].left,
                        top: labels[i].top,
                        width: labels[i].width,
                        child: _BoxLabel(
                          text: _labelText(boxes[i]),
                          t: Curves.easeOutBack.transform(((progress(i) - 0.8) / 0.2).clamp(0.0, 1.0)) * widget.labels,
                        ),
                      ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }

  static String _labelText(DetectedComponent c) => '${c.name} · ${(c.confidence * 100).round()}%';
  static const _labelStyle = TextStyle(color: _night, fontSize: 11, fontWeight: FontWeight.w800);

  /// Cada etiqueta en la esquina de su caja; si choca con una ya puesta, baja (o sube) hasta
  /// quedar libre. Sin salirse de la foto.
  static List<Rect> _placeLabels(List<DetectedComponent> boxes, List<Rect> rects, Size size, TextStyle style, TextScaler scaler) {
    final placed = <Rect>[];
    for (var i = 0; i < boxes.length; i++) {
      final tp = TextPainter(
        text: TextSpan(text: _labelText(boxes[i]), style: style),
        textDirection: TextDirection.ltr,
        textScaler: scaler,
        maxLines: 1,
      )..layout();
      final lw = math.min(tp.width + 18, size.width - 12);
      final lh = tp.height + 8;
      final left = rects[i].left.clamp(6.0, math.max(6.0, size.width - lw - 6)).toDouble();
      var top = (rects[i].top + 6).clamp(6.0, size.height - lh - 6).toDouble();
      var r = Rect.fromLTWH(left, top, lw, lh);
      var guard = 0;
      while (placed.any((p) => p.inflate(4).overlaps(r)) && guard++ < 20) {
        top += lh + 4;
        if (top > size.height - lh - 6) top = 6 + (guard * 7) % 30;
        r = Rect.fromLTWH(left, top, lw, lh);
      }
      placed.add(r);
    }
    return placed;
  }
}

class _BoxLabel extends StatelessWidget {
  const _BoxLabel({required this.text, required this.t});
  final String text;
  final double t;

  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.topLeft,
    child: Opacity(
      opacity: t.clamp(0.0, 1.0),
      child: Transform.scale(
        scale: 0.6 + 0.4 * t,
        alignment: Alignment.topLeft,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          decoration: BoxDecoration(
            color: _white,
            borderRadius: BorderRadius.circular(9),
            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.25), blurRadius: 8, offset: const Offset(0, 2))],
          ),
          child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: _PhotoWithBoxesState._labelStyle),
        ),
      ),
    ),
  );
}

class _BoxPainter extends CustomPainter {
  _BoxPainter({required this.progress, required this.glow});
  final double progress;
  final Color glow;

  @override
  void paint(Canvas canvas, Size size) {
    if (progress <= 0) return;
    final rr = RRect.fromRectAndRadius((Offset.zero & size).deflate(1.5), const Radius.circular(14));
    final path = Path()..addRRect(rr);
    final drawn = Path();
    for (final m in path.computeMetrics()) {
      drawn.addPath(m.extractPath(0, m.length * progress), Offset.zero);
    }
    canvas.drawPath(
      drawn,
      Paint()
        ..color = glow.withValues(alpha: 0.7)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 6
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 5),
    );
    canvas.drawPath(
      drawn,
      Paint()
        ..color = _white
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5
        ..strokeCap = StrokeCap.round,
    );
    // Relleno tenue al cerrarse.
    if (progress >= 1) canvas.drawRRect(rr, Paint()..color = _white.withValues(alpha: 0.08));
  }

  @override
  bool shouldRepaint(_BoxPainter old) => old.progress != progress || old.glow != glow;
}

/// Registrado: check que se dibuja, el mensaje de Luna y cómo va el día.
class _DoneView extends StatefulWidget {
  const _DoneView({super.key, required this.confirmation, required this.onDone, required this.onAgain});
  final PhotoConfirmation confirmation;
  final VoidCallback onDone;
  final VoidCallback onAgain;

  @override
  State<_DoneView> createState() => _DoneViewState();
}

class _DoneViewState extends State<_DoneView> {
  final _confetti = ConfettiController();
  bool _typing = true;
  Timer? _typingTimer;

  @override
  void initState() {
    super.initState();
    HapticFeedback.heavyImpact();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !Motion.reduced(context)) _confetti.burst(origin: const Offset(0.5, 0.16), count: 70);
    });
    _typingTimer = Timer(const Duration(milliseconds: 650), () {
      if (mounted) setState(() => _typing = false);
    });
  }

  @override
  void dispose() {
    _typingTimer?.cancel();
    _confetti.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.confirmation;
    final b = context.brand;
    final g = b.grays;
    final t = c.targets;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Confetti(
      controller: _confetti,
      colors: b.ringColors,
      child: ListView(
        key: const Key('photo-done'),
        padding: EdgeInsets.fromLTRB(16, 12, 16, 24 + bottom),
        children: [
          const Center(child: _CheckBadge()),
          const SizedBox(height: 16),
          const Entrance(
            index: 1,
            child: Text(
              '¡Registrado!',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: _white, letterSpacing: -1),
            ),
          ),
          const SizedBox(height: 4),
          Entrance(
            index: 2,
            child: Text(
              '${c.foodLog.foodName} en ${c.foodLog.mealName} · ${number(c.foodLog.macros.kcal)} kcal',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: _white.withValues(alpha: 0.7)),
            ),
          ),
          const SizedBox(height: 22),
          // Luna, la asistente, comenta el registro.
          Entrance(
            index: 3,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: b.heroGradient,
                    boxShadow: [BoxShadow(color: b.glow, blurRadius: 14)],
                  ),
                  child: Icon(Icons.auto_awesome_rounded, size: 19, color: b.fillForeground),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: AnimatedSize(
                    duration: const Duration(milliseconds: 360),
                    curve: Curves.easeOutCubic,
                    alignment: Alignment.bottomLeft,
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      decoration: BoxDecoration(
                        color: _white.withValues(alpha: 0.12),
                        borderRadius: const BorderRadius.only(
                          topLeft: Radius.circular(22),
                          topRight: Radius.circular(22),
                          bottomRight: Radius.circular(22),
                          bottomLeft: Radius.circular(6),
                        ),
                        border: Border.all(color: _white.withValues(alpha: 0.12)),
                      ),
                      child: _typing
                          ? Align(
                              alignment: Alignment.centerLeft,
                              child: PulseDots(color: _white.withValues(alpha: 0.8), size: 6),
                            )
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'LUNA',
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w800,
                                    letterSpacing: 1.4,
                                    color: _white.withValues(alpha: 0.55),
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  c.message,
                                  key: const Key('luna-message'),
                                  style: const TextStyle(color: _white, fontSize: 15, height: 1.4, fontWeight: FontWeight.w600),
                                ),
                              ],
                            ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          Entrance(
            index: 4,
            child: Container(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
              decoration: BoxDecoration(color: g.card, borderRadius: BorderRadius.circular(30)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text('Tu día', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                      ),
                      if (t != null) KcalLeftChip(left: t.kcal - c.totals.kcal),
                    ],
                  ),
                  const SizedBox(height: 14),
                  NutritionRow(totals: c.totals, targets: t, ringSize: 128),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          Entrance(
            index: 5,
            child: BrandButton(label: 'Listo', icon: Icons.check_rounded, onTap: widget.onDone),
          ),
          const SizedBox(height: 10),
          Entrance(
            index: 6,
            child: Semantics(
              button: true,
              child: Pressable(
                onTap: widget.onAgain,
                child: Container(
                  height: 52,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: _white.withValues(alpha: 0.10),
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: _white.withValues(alpha: 0.14)),
                  ),
                  child: const Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(Icons.photo_camera_rounded, color: _white, size: 20),
                      SizedBox(width: 8),
                      Text(
                        'Otra foto',
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: _white),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Círculo de la marca que rebota y un check que se traza.
class _CheckBadge extends StatefulWidget {
  const _CheckBadge();

  @override
  State<_CheckBadge> createState() => _CheckBadgeState();
}

class _CheckBadgeState extends State<_CheckBadge> with SingleTickerProviderStateMixin {
  late final _t = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _t.value = 1;
    } else if (_t.value == 0 && !_t.isAnimating) {
      _t.forward();
    }
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return AnimatedBuilder(
      animation: _t,
      builder: (context, _) {
        final pop = Motion.bouncyCurve.transform((_t.value / 0.6).clamp(0.0, 1.0));
        final check = Curves.easeOutCubic.transform(((_t.value - 0.35) / 0.5).clamp(0.0, 1.0));
        return Transform.scale(
          scale: pop,
          child: Container(
            width: 96,
            height: 96,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: b.heroGradient,
              boxShadow: [BoxShadow(color: b.glow, blurRadius: 36, spreadRadius: 2)],
            ),
            child: CustomPaint(
              painter: _CheckPainter(progress: check, color: b.fillForeground),
            ),
          ),
        );
      },
    );
  }
}

class _CheckPainter extends CustomPainter {
  _CheckPainter({required this.progress, required this.color});
  final double progress;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    if (progress <= 0) return;
    final w = size.width;
    final path = Path()
      ..moveTo(w * 0.29, w * 0.52)
      ..lineTo(w * 0.44, w * 0.66)
      ..lineTo(w * 0.72, w * 0.37);
    final drawn = Path();
    for (final m in path.computeMetrics()) {
      drawn.addPath(m.extractPath(0, m.length * progress), Offset.zero);
    }
    canvas.drawPath(
      drawn,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = w * 0.085
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
  }

  @override
  bool shouldRepaint(_CheckPainter old) => old.progress != progress || old.color != color;
}

/// La foto arriba, siempre completa y con sus esquinas: al subir el resultado se achica (fija
/// bajo la barra) en vez de cortarse contra el borde.
class _PhotoScroll extends StatelessWidget {
  const _PhotoScroll({super.key, required this.photo, required this.ratio, required this.children, required this.bottom});

  /// La foto según cuánto se ven las etiquetas.
  final Widget Function(double labels) photo;
  final double ratio;
  final List<Widget> children;
  final double bottom;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final full = (box.maxWidth - 32) / ratio;
      final max = math.min(full, box.maxHeight * 0.5) + 22;
      return CustomScrollView(
        slivers: [
          SliverPersistentHeader(
            pinned: true,
            delegate: _PhotoHeader(photo: photo, max: max, min: math.min(max, 150)),
          ),
          SliverPadding(
            padding: EdgeInsets.fromLTRB(16, 0, 16, bottom),
            sliver: SliverList.list(children: children),
          ),
        ],
      );
    },
  );
}

class _PhotoHeader extends SliverPersistentHeaderDelegate {
  _PhotoHeader({required this.photo, required this.max, required this.min});
  final Widget Function(double labels) photo;
  final double max;
  final double min;

  @override
  double get maxExtent => max;
  @override
  double get minExtent => min;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) {
    // Fondo igual al de la pantalla en esta franja (para que lo que sube por detrás no se vea),
    // muestreado del mismo degradado; el borde de abajo se desvanece.
    final b = context.brand;
    final screen = MediaQuery.sizeOf(context).height;
    final top = MediaQuery.paddingOf(context).top + _TopBar.height;
    final extent = (max - shrinkOffset).clamp(min, max);
    final stops = [0.0, 0.25, 0.5, 0.75, 1.0];
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          stops: stops,
          colors: [
            for (final f in stops) _pageColor(b, (top + extent * f) / screen).withValues(alpha: f < 0.75 ? 1 : (1 - f) * 4),
          ],
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
        // La foto (con sus cajas) se escala entera: el alto manda y el ancho sigue la proporción.
        child: Center(child: photo(max <= min ? 1 : (((extent - min) / (max - min) - 0.45) / 0.4).clamp(0.0, 1.0))),
      ),
    );
  }

  @override
  bool shouldRebuild(_PhotoHeader old) => old.photo != photo || old.max != max || old.min != min;
}
