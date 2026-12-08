import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../models/diet.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import 'food_tab.dart';

typedef PickImage = Future<UploadImage?> Function(ImageSource source);

/// Cámara o galería. En pruebas se reemplaza.
final pickImageProvider = Provider<PickImage>((ref) => (source) async {
      final file = await ImagePicker().pickImage(source: source, maxWidth: 1568, maxHeight: 1568, imageQuality: 85);
      if (file == null) return null;
      return UploadImage(bytes: await file.readAsBytes(), filename: file.name);
    });

enum _Stage { pick, analyzing, result, confirming, done }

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
      setState(() {
        _analysis = a;
        _choice = a.candidates.firstOrNull;
        _portion = suggested;
        _stage = _Stage.result;
      });
      if (_choice != null) _loadFood(_choice!);
    } catch (e) {
      final err = ApiException.from(e);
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
      final c = await ref.read(servicesProvider).food.confirmPhoto(
            a.id,
            foodId: _choice!.foodId,
            portionFactor: _portion?.factor ?? a.suggestedFactor,
            mealName: _meal!,
          );
      ref.invalidate(foodDayProvider(ref.read(todayProvider)));
      setState(() {
        _confirmation = c;
        _stage = _Stage.done;
      });
    } catch (e) {
      setState(() {
        _error = ApiException.from(e).message;
        _stage = _Stage.result;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final diet = ref.watch(planProvider).value?.diet;
    _meal ??= mealForNow(diet, DateTime.now());
    final inactive = ref.watch(activeMembershipProvider)?.inactive ?? false;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Foto del plato'),
        leading: IconButton(
          tooltip: 'Cerrar',
          icon: const Icon(Icons.close_rounded),
          onPressed: () => context.canPop() ? context.pop() : context.go('/comer'),
        ),
      ),
      body: SafeArea(
        child: switch (_stage) {
          _Stage.pick => _pickView(diet, inactive),
          _Stage.analyzing => _busyView('Mirando tu plato…'),
          _Stage.result || _Stage.confirming => _resultView(),
          _Stage.done => _doneView(),
        },
      ),
    );
  }

  Widget _busyView(String text) => Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_image != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 20),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(20),
                  child: Image.memory(_image!.bytes, height: 200, fit: BoxFit.cover),
                ),
              ),
            const CircularProgressIndicator(),
            const SizedBox(height: 12),
            Text(text),
          ],
        ),
      );

  Widget _pickView(Diet? diet, bool inactive) => ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text('¿Qué comida es?', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          ChoiceRow<String>(
            options: mealNames(diet),
            selected: _meal,
            label: (m) => m,
            onSelect: (m) => setState(() => _meal = m),
          ),
          const SizedBox(height: 20),
          if (_error != null) ...[
            Notice(key: const Key('photo-error'), text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
            const SizedBox(height: 16),
          ],
          if (inactive)
            const Notice(text: 'Tu membresía está inactiva: no puedes registrar comidas.')
          else ...[
            FilledButton.icon(
              key: const Key('photo-camera'),
              onPressed: () => _pick(ImageSource.camera),
              icon: const Icon(Icons.photo_camera_rounded),
              label: const Text('Tomar foto'),
            ),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              key: const Key('photo-gallery'),
              onPressed: () => _pick(ImageSource.gallery),
              icon: const Icon(Icons.photo_library_outlined),
              label: const Text('Elegir de la galería'),
            ),
          ],
          const SizedBox(height: 20),
          const Muted(
            'Toma la foto desde arriba, con todo el plato a la vista. Tú confirmas el plato y la porción antes de registrar.',
            size: 13,
          ),
        ],
      );

  Widget _resultView() {
    final a = _analysis!;
    final b = context.brand;
    final choice = _choice;
    final food = choice == null ? null : _foods[choice.foodId];
    final grams = _portion?.grams;
    final macros = food != null && grams != null ? food.forGrams(grams) : null;
    final busy = _stage == _Stage.confirming;
    if (!a.hasFood) {
      return ListView(
        padding: const EdgeInsets.all(20),
        children: [
          _PhotoWithBoxes(image: _image!, size: _imageSize, components: const []),
          const SizedBox(height: 16),
          const Notice(text: 'No vemos comida en la foto. Prueba otra vez con el plato completo a la vista.'),
          const SizedBox(height: 16),
          FilledButton(onPressed: () => setState(() => _stage = _Stage.pick), child: const Text('Tomar otra foto')),
        ],
      );
    }
    return ListView(
      key: const Key('photo-result'),
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      children: [
        if (a.simulated)
          const Padding(
            padding: EdgeInsets.only(bottom: 10),
            child: Notice(key: Key('demo-mode'), icon: Icons.science_outlined, text: 'Modo demostración: el resultado es de prueba.'),
          ),
        _PhotoWithBoxes(image: _image!, size: _imageSize, components: a.components),
        const SizedBox(height: 16),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Text(choice?.name ?? 'Elige el plato',
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
            ),
            if (choice != null && choice.confidence < 1) _Confidence(value: choice.confidence),
          ],
        ),
        const SizedBox(height: 12),
        ...[
          const Muted('¿Es otro?'),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final c in a.candidates)
                ChoiceChip(
                  label: Text(c.name),
                  selected: c.foodId == choice?.foodId,
                  showCheckmark: false,
                  onSelected: (_) {
                    setState(() => _choice = c);
                    _loadFood(c);
                  },
                ),
              if (choice != null && !a.candidates.any((c) => c.foodId == choice.foodId))
                ChoiceChip(label: Text(choice.name), selected: true, showCheckmark: false, onSelected: (_) {}),
              ActionChip(
                key: const Key('photo-search-other'),
                avatar: const Icon(Icons.search_rounded, size: 18),
                label: const Text('Buscar otro'),
                onPressed: _searchOther,
              ),
            ],
          ),
        ],
        const SizedBox(height: 16),
        const Muted('¿Cuánto comiste?'),
        const SizedBox(height: 6),
        ChoiceRow<PortionOption>(
          options: a.portionOptions,
          selected: _portion,
          label: (o) => '${o.label} · ${decimal(o.grams)} g',
          onSelect: (o) => setState(() => _portion = o),
        ),
        const SizedBox(height: 16),
        if (macros != null)
          Panel(
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    children: [
                      Text(number(macros.kcal), key: const Key('photo-kcal'), style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: b.primary)),
                      const Muted('kcal', size: 12),
                    ],
                  ),
                ),
                for (final m in [
                  ('Proteína', macros.proteinG),
                  ('Carbos', macros.carbsG),
                  ('Grasas', macros.fatG),
                ])
                  Expanded(
                    child: Column(
                      children: [
                        Text('${decimal(m.$2)} g', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                        Muted(m.$1, size: 12),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        const SizedBox(height: 10),
        const Muted(
          'Valores estimados con las Tablas Peruanas de Composición de Alimentos (INS/CENAN). Confírmalos antes de registrar.',
          size: 11,
        ),
        Muted(a.remainingToday == 1 ? 'Te queda 1 foto hoy.' : 'Te quedan ${a.remainingToday} fotos hoy.', size: 11),
        if (_error != null) ...[
          const SizedBox(height: 10),
          Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
        ],
        const SizedBox(height: 16),
        FilledButton.icon(
          key: const Key('photo-confirm'),
          onPressed: busy || choice == null ? null : _confirm,
          icon: busy
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
              : const Icon(Icons.check_rounded),
          label: Text('Confirmar y registrar en $_meal'),
        ),
      ],
    );
  }

  Widget _doneView() {
    final c = _confirmation!;
    final b = context.brand;
    final t = c.targets;
    return ListView(
      key: const Key('photo-done'),
      padding: const EdgeInsets.all(20),
      children: [
        Notice(kind: NoticeKind.success, icon: Icons.check_circle_rounded, text: '${c.foodLog.foodName} registrado en ${c.foodLog.mealName}.'),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(20)),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.auto_awesome_rounded, color: b.softForeground),
              const SizedBox(width: 10),
              Expanded(
                child: Text(c.message, key: const Key('luna-message'), style: TextStyle(color: b.softForeground, height: 1.4, fontWeight: FontWeight.w500)),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Panel(
          child: Row(
            children: [
              CalorieRing(value: c.totals.kcal, target: t?.kcal),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  children: [
                    MacroBar(label: 'Proteína', value: c.totals.proteinG, target: t?.proteinG, strong: true),
                    const SizedBox(height: 6),
                    MacroBar(label: 'Carbohidratos', value: c.totals.carbsG, target: t?.carbsG),
                    const SizedBox(height: 6),
                    MacroBar(label: 'Grasas', value: c.totals.fatG, target: t?.fatG),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        FilledButton(onPressed: () => context.canPop() ? context.pop() : context.go('/comer'), child: const Text('Listo')),
        TextButton(
          onPressed: () => setState(() {
            _stage = _Stage.pick;
            _analysis = null;
            _image = null;
          }),
          child: const Text('Otra foto'),
        ),
      ],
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
        ? ('Seguro', const Color(0xff0b6b39))
        : value >= 0.5
            ? ('Probable', const Color(0xff7a4a00))
            : ('Revisa', const Color(0xffb42323));
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(color: context.grays.secondary, borderRadius: BorderRadius.circular(12)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
          const SizedBox(width: 6),
          Text('$label · $pct %', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

/// La foto con las cajas de lo que se detectó (coordenadas 0..1).
class _PhotoWithBoxes extends StatelessWidget {
  const _PhotoWithBoxes({required this.image, required this.size, required this.components});
  final UploadImage image;
  final Size? size;
  final List<DetectedComponent> components;

  @override
  Widget build(BuildContext context) {
    final ratio = size == null || size!.height == 0 ? 4 / 3 : size!.width / size!.height;
    return ClipRRect(
      borderRadius: BorderRadius.circular(20),
      child: AspectRatio(
        aspectRatio: ratio.clamp(0.6, 2.0),
        child: LayoutBuilder(
          builder: (context, box) => Stack(
            fit: StackFit.expand,
            children: [
              Image.memory(image.bytes, fit: BoxFit.cover),
              for (final c in components.where((c) => c.box != null))
                Positioned(
                  left: c.box!.left * box.maxWidth,
                  top: c.box!.top * box.maxHeight,
                  width: (c.box!.right - c.box!.left) * box.maxWidth,
                  height: (c.box!.bottom - c.box!.top) * box.maxHeight,
                  child: Container(
                    key: Key('box-${c.name}'),
                    decoration: BoxDecoration(
                      border: Border.all(color: Colors.white, width: 2),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    alignment: Alignment.topLeft,
                    child: Container(
                      margin: const EdgeInsets.all(4),
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.65), borderRadius: BorderRadius.circular(6)),
                      child: Text(
                        '${c.name} · ${(c.confidence * 100).round()}%',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
