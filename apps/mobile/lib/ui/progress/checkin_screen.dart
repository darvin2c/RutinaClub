import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../models/json.dart';
import '../../models/tracking.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../../state/mode.dart';
import '../direct/coach_screen.dart' show coachSubscriptionProvider;
import '../../state/session.dart';
import '../common.dart';
import '../notifications/notifications_screen.dart' show askPushInContext;
import '../food/photo_screen.dart' show pickImageProvider;
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../fx/photo_source.dart';
import '../fx/ruler_picker.dart';
import 'progress_tab.dart' show latestMeasures;

/// Nuevo check-in: el peso con una regla (o escribiéndolo), % de grasa, medidas con la anterior
/// a la vista, hasta 3 fotos y una nota. El peso arranca en el último registrado, apagado: solo se
/// envía si lo tocas. Con [editing], el mismo formulario corrige un check-in ya enviado (o lo borra).
class CheckinScreen extends ConsumerStatefulWidget {
  const CheckinScreen({super.key, this.editing});

  /// El check-in que se corrige: sus datos y fotos vienen puestos.
  final Checkin? editing;

  @override
  ConsumerState<CheckinScreen> createState() => _CheckinScreenState();
}

class _CheckinScreenState extends ConsumerState<CheckinScreen> {
  /// Por su cuenta no hay equipo que lo revise: lo usa su entrenador IA.
  bool get _direct => ref.read(modeProvider) == AppMode.direct;

  /// Su entrenador IA ajusta el plan con esto (no con la prueba vencida: queda en pausa).
  bool get _adjusts => ref.read(coachSubscriptionProvider).value?.status != 'lapsed';

  String get _directSaved =>
      _adjusts ? 'Check-in guardado. Tu entrenador IA lo usa para ajustar tu plan.' : 'Check-in guardado. Lo ves en Progreso.';

  final _weight = TextEditingController();
  final _weightFocus = FocusNode();
  final _scroll = ScrollController();
  final _fat = TextEditingController();
  final _note = TextEditingController();
  final _measures = {for (final k in measurementNames.keys) k: TextEditingController()};
  final List<UploadImage> _photos = [];

  /// Al corregir: las fotos que ya estaban y siguen (sus URL).
  late final List<String> _kept = [...?widget.editing?.photoUrls];
  double? _suggested;
  bool _busy = false;
  bool _deleting = false;
  String? _error;

  Checkin? get _editing => widget.editing;

  @override
  void initState() {
    super.initState();
    _weightFocus.addListener(() => setState(() {}));
    final c = _editing;
    if (c == null) return;
    String t(double? v) => v == null ? '' : decimal(v);
    _weight.text = t(c.weightKg);
    _fat.text = t(c.bodyFatPct);
    _note.text = c.note ?? '';
    _measures.forEach((k, ctl) => ctl.text = t(c.measurements[k]));
  }

  @override
  void dispose() {
    _weight.dispose();
    _weightFocus.dispose();
    _scroll.dispose();
    _fat.dispose();
    _note.dispose();
    for (final c in _measures.values) {
      c.dispose();
    }
    super.dispose();
  }

  bool get _dirty => _editing != null ? _changes().isNotEmpty || _photos.isNotEmpty : _dirtyNew;

  bool get _dirtyNew =>
      _weight.text.isNotEmpty ||
      _fat.text.isNotEmpty ||
      _note.text.trim().isNotEmpty ||
      _photos.isNotEmpty ||
      _measures.values.any((c) => c.text.isNotEmpty);

  /// Salir sin perder lo escrito por accidente: si hay algo, se pregunta.
  Future<void> _leave() async {
    FocusManager.instance.primaryFocus?.unfocus();
    if (_dirty && !_busy) {
      final ok = await showConfirmSheet(
        context,
        title: _editing != null ? '¿Descartar los cambios?' : '¿Descartar el check-in?',
        message: _editing != null ? 'El check-in queda como estaba.' : 'Lo que escribiste no se enviará.',
        confirm: 'Descartar',
        cancel: 'Seguir editando',
        icon: Icons.delete_outline_rounded,
      );
      if (!ok || !mounted) return;
    }
    _exit();
  }

  /// Sale ya permitido: reconstruye para que PopScope deje pasar y luego sale.
  void _exit() {
    setState(() => _left = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.canPop() ? context.pop() : context.go('/progreso');
    });
  }

  bool _left = false;

  double? _num(TextEditingController c) => double.tryParse(c.text.trim().replaceAll(',', '.'));

  Future<void> _addPhoto() async {
    final source = await showPhotoSourceSheet(
      context,
      subtitle: 'De frente, de perfil o de espalda, con la misma luz cada semana.',
    );
    if (source == null) return;
    final img = await ref.read(pickImageProvider)(source);
    if (img != null && mounted) {
      HapticFeedback.mediumImpact();
      setState(() => _photos.add(img));
    }
  }

  /// Lo que cambió respecto del check-in que se corrige (vacío si nada): lo que se borra va en `null`.
  Json _changes() {
    final c = _editing!;
    final out = <String, dynamic>{};
    final w = _num(_weight);
    if (w != c.weightKg) out['weightKg'] = w;
    final f = _num(_fat);
    if (f != c.bodyFatPct) out['bodyFatPct'] = f;
    final m = <String, double>{};
    _measures.forEach((k, ctl) {
      final v = _num(ctl);
      if (v != null) m[k] = v;
    });
    final same = m.length == c.measurements.length && m.entries.every((e) => c.measurements[e.key] == e.value);
    if (!same) out['measurements'] = m;
    final note = _note.text.trim();
    if (note != (c.note ?? '').trim()) out['note'] = note.isEmpty ? null : note;
    if (_kept.length != c.photoUrls.length) out['keepPhotos'] = _kept;
    return out;
  }

  Future<void> _saveEdit() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final c = _editing!;
    final changes = _changes();
    if (changes.isEmpty && _photos.isEmpty) {
      _exit();
      return;
    }
    final empty = _num(_weight) == null &&
        _measures.values.every((x) => _num(x) == null) &&
        _num(_fat) == null &&
        _kept.isEmpty &&
        _photos.isEmpty &&
        _note.text.trim().isEmpty;
    if (empty) {
      HapticFeedback.heavyImpact();
      setState(() => _error = 'Así quedaría vacío. Si ya no lo quieres, bórralo abajo.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      // Las nuevas se suman a las que quedan: la API necesita saber cuáles quedan.
      if (_photos.isNotEmpty) changes['keepPhotos'] = _kept;
      await ref.read(servicesProvider).tracking.updateCheckin(c.id, changes, _photos);
      ref.invalidate(checkinsProvider);
      ref.invalidate(progressProvider);
      HapticFeedback.mediumImpact();
      if (mounted) {
        context.toast('Check-in corregido');
        _exit();
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  Future<void> _delete() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final ok = await showConfirmSheet(
      context,
      title: '¿Borrar check-in?',
      message: 'Se borran el peso, las medidas, la nota y las fotos de este día, y tu progreso se recalcula. No se puede deshacer.',
      confirm: 'Borrar',
      cancel: 'Cancelar',
      icon: Icons.delete_outline_rounded,
      danger: true,
    );
    if (!ok || !mounted) return;
    setState(() {
      _deleting = true;
      _error = null;
    });
    try {
      await ref.read(servicesProvider).tracking.deleteCheckin(_editing!.id);
      ref.invalidate(checkinsProvider);
      ref.invalidate(progressProvider);
      HapticFeedback.mediumImpact();
      if (mounted) {
        context.toast('Check-in borrado');
        _exit();
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _deleting = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  Future<void> _save() async {
    if (_editing != null) return _saveEdit();
    FocusManager.instance.primaryFocus?.unfocus();
    final measurements = <String, double>{};
    _measures.forEach((k, c) {
      final v = _num(c);
      if (v != null) measurements[k] = v;
    });
    final input = CheckinInput(
      date: dayKey(DateTime.now()),
      weightKg: _num(_weight),
      bodyFatPct: _num(_fat),
      measurements: measurements,
      note: _note.text,
    );
    if (input.weightKg == null && measurements.isEmpty && _photos.isEmpty && _note.text.trim().isEmpty) {
      HapticFeedback.heavyImpact();
      setState(() => _error = 'Escribe al menos tu peso, una medida o agrega una foto.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(servicesProvider).tracking.createCheckin(input, _photos);
      ref.invalidate(checkinsProvider);
      ref.invalidate(progressProvider);
      HapticFeedback.mediumImpact();
      if (mounted) {
        final direct = _direct;
        context.toast(direct ? _directSaved : 'Check-in enviado. Tu equipo lo revisará.');
        final root = Navigator.of(context, rootNavigator: true).context;
        _exit();
        // Al cerrar: ofrecer el aviso de cuando lo revisen (una vez, si Android aún no preguntó).
        // Por su cuenta nadie lo revisa: no hay aviso que ofrecer.
        if (!direct) {
          Future<void>.delayed(const Duration(milliseconds: 900), () async {
            if (!root.mounted) return;
            await askPushInContext(
              root,
              reason: 'checkin',
              title: '¿Te avisamos cuando lo revisen?',
              message: 'Te llega un aviso cuando tu entrenador revise tu check-in, aunque la app esté cerrada.',
            );
          }).ignore();
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = ApiException.from(e).message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final editing = _editing;
    // Corregir lo ya enviado se puede aunque la membresía esté inactiva.
    final inactive = editing == null && (ref.watch(activeMembershipProvider)?.inactive ?? false);
    final progress = ref.watch(progressProvider).value;
    final b = context.brand;
    final g = b.grays;
    // Al corregir, "antes" es el registro anterior a este, no este mismo.
    _suggested ??= editing == null
        ? progress?.weight.lastOrNull?.kg
        : progress?.weight.where((w) => w.date.compareTo(editing.date) < 0).lastOrNull?.kg;
    final photoCount = _kept.length + _photos.length;
    final lastMeasures = latestMeasures(progress?.measurements ?? const []);
    final typed = _num(_weight);
    final rulerValue = typed ?? _suggested ?? 70;
    final top = MediaQuery.paddingOf(context).top;
    var i = 0;
    return PopScope(
      canPop: _left || !_dirty,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _leave();
      },
      // Tocar fuera de un campo cierra el teclado.
      child: GestureDetector(
        behavior: HitTestBehavior.translucent,
        excludeFromSemantics: true,
        onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
        child: Scaffold(
          backgroundColor: Colors.transparent,
          body: BrandBackdrop(
            scroll: _scroll,
            child: Stack(
              children: [
                Positioned.fill(
                  child: ListView(
                    key: const Key('checkin-list'),
                    controller: _scroll,
                    padding: EdgeInsets.fromLTRB(20, top + 8, 20, 28 + MediaQuery.paddingOf(context).bottom),
                    children: [
                      Row(
                        children: [RoundIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Volver', size: 42, onTap: _leave)],
                      ),
                      const SizedBox(height: 10),
                      Entrance(
                        index: i++,
                        child: ScreenTitle(
                          eyebrow: editing != null ? weekdayDate(editing.date) : longDay(DateTime.now()),
                          title: editing != null ? 'Corregir check-in' : 'Check-in',
                          subtitle: editing != null
                              ? 'Cambia lo que haga falta o bórralo. Tu progreso se recalcula.'
                              : !_direct
                              ? 'Cómo vas esta semana. Tu equipo lo revisa.'
                              : ref.watch(coachSubscriptionProvider).value?.status == 'lapsed'
                                  ? 'Cómo vas esta semana. Lo verás en tu progreso.'
                                  : 'Cómo vas esta semana. Tu entrenador IA ajusta tu plan con esto.',
                        ),
                      ),
                      const SizedBox(height: 18),
                      if (inactive)
                        const Padding(
                          padding: EdgeInsets.only(bottom: 12),
                          child: Notice(text: 'Tu membresía está inactiva: no puedes enviar check-ins.'),
                        ),
                      // Peso: número grande editable y regla.
                      Entrance(
                        index: i++,
                        child: Surface(
                          padding: const EdgeInsets.fromLTRB(18, 16, 18, 10),
                          child: Column(
                            children: [
                              Row(
                                children: [
                                  Text(
                                    'PESO',
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: 1.4,
                                      color: g.mutedForeground,
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  const Spacer(),
                                  if (_suggested != null)
                                    Flexible(
                                      flex: 8,
                                      child: Muted(
                                        typed == null ? 'El último: ${decimal(_suggested)} kg' : 'Antes: ${decimal(_suggested)} kg',
                                        size: 12,
                                        maxLines: 1,
                                        align: TextAlign.end,
                                      ),
                                    ),
                                ],
                              ),
                              // La cifra se dibuja como texto (con "kg" pegado); encima va un campo
                              // invisible que recibe lo que se escribe. Con foco, una raya de la marca.
                              _WeightInput(
                                controller: _weight,
                                focusNode: _weightFocus,
                                placeholder: decimal(_suggested ?? 70),
                                onChanged: () => setState(() {}),
                              ),
                              AnimatedSwitcher(
                                duration: const Duration(milliseconds: 220),
                                child: typed == null
                                    ? Muted('Desliza la regla o toca el número', size: 12, key: const ValueKey('hint'))
                                    : _WeightDelta(now: typed, before: _suggested, key: const ValueKey('delta')),
                              ),
                              const SizedBox(height: 6),
                              RulerPicker(
                                key: const Key('checkin-ruler'),
                                value: rulerValue,
                                active: typed != null,
                                onChanged: (v) {
                                  final t = decimal(v);
                                  if (_weight.text != t) {
                                    _weight.text = t;
                                    _weight.selection = TextSelection.collapsed(offset: t.length);
                                    setState(() {});
                                  }
                                },
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Entrance(
                        index: i++,
                        child: Surface(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Text(
                                'Medidas',
                                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3),
                              ),
                              const SizedBox(height: 2),
                              const Muted('Opcional. Lo de la vez anterior va en gris.', size: 12.5),
                              const SizedBox(height: 12),
                              // Alto que crece con la letra del sistema (con una proporción fija, a 130 %
                              // el número no entraba).
                              GridView(
                                gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                                  crossAxisCount: 2,
                                  mainAxisSpacing: 10,
                                  crossAxisSpacing: 10,
                                  mainAxisExtent: 20 + 46 * MediaQuery.textScalerOf(context).scale(1),
                                ),
                                shrinkWrap: true,
                                padding: EdgeInsets.zero,
                                physics: const NeverScrollableScrollPhysics(),
                                children: [
                                  _MeasureField(controller: _fat, label: '% grasa', unit: '%', key: const Key('checkin-fat')),
                                  for (final e in measurementNames.entries)
                                    _MeasureField(
                                      controller: _measures[e.key]!,
                                      label: e.value,
                                      unit: 'cm',
                                      previous: lastMeasures[e.key],
                                    ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Entrance(
                        index: i++,
                        child: Surface(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                children: [
                                  const Expanded(
                                    child: Text(
                                      'Fotos',
                                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3),
                                    ),
                                  ),
                                  Muted('$photoCount de 3', size: 12.5),
                                ],
                              ),
                              const SizedBox(height: 12),
                              Row(
                                children: [
                                  for (var k = 0; k < 3; k++) ...[
                                    if (k > 0) const SizedBox(width: 10),
                                    Expanded(
                                      child: AspectRatio(
                                        aspectRatio: 3 / 4,
                                        child: k < _kept.length
                                            ? _PhotoSlot(
                                                key: ValueKey(_kept[k]),
                                                index: k,
                                                url: _kept[k],
                                                onRemove: () => setState(() => _kept.removeAt(k)),
                                              )
                                            : k < photoCount
                                                ? PopIn(
                                                    key: ValueKey(_photos[k - _kept.length]),
                                                    index: 0,
                                                    child: _PhotoSlot(
                                                      index: k,
                                                      image: _photos[k - _kept.length],
                                                      onRemove: () => setState(() => _photos.removeAt(k - _kept.length)),
                                                    ),
                                                  )
                                                : _EmptySlot(enabled: k == photoCount, onTap: _addPhoto),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Entrance(
                        index: i++,
                        child: Surface(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Text(
                                '¿Cómo te sentiste?',
                                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3),
                              ),
                              const SizedBox(height: 10),
                              TextField(
                                key: const Key('checkin-note'),
                                controller: _note,
                                maxLines: 3,
                                minLines: 2,
                                textCapitalization: TextCapitalization.sentences,
                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                                decoration: InputDecoration(
                                  hintText: 'Energía, hambre, sueño, cómo te fue con la rutina…',
                                  filled: true,
                                  fillColor: g.secondary,
                                  border: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(16),
                                    borderSide: BorderSide.none,
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(16),
                                    borderSide: BorderSide(color: b.fill, width: 1.5),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      AnimatedSize(
                        duration: const Duration(milliseconds: 260),
                        child: _error == null
                            ? const SizedBox(width: double.infinity)
                            : Padding(
                                padding: const EdgeInsets.only(top: 12),
                                child: Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
                              ),
                      ),
                      const SizedBox(height: 18),
                      BrandButton(
                        key: const Key('checkin-save'),
                        icon: editing != null ? Icons.check_rounded : Icons.send_rounded,
                        label: editing != null ? 'Guardar cambios' : 'Enviar check-in',
                        busy: _busy,
                        onTap: inactive || _deleting ? null : _save,
                      ),
                      if (editing != null) ...[
                        const SizedBox(height: 10),
                        BrandButton(
                          key: const Key('checkin-delete'),
                          icon: Icons.delete_outline_rounded,
                          label: 'Borrar check-in',
                          secondary: true,
                          busy: _deleting,
                          onTap: _busy ? null : _delete,
                        ),
                      ],
                    ],
                  ),
                ),
                StatusBarVeil(scroll: _scroll),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Un número de medida: hasta 3 cifras y un decimal (con punto o coma). Lo demás no entra.
final measureFormatter = TextInputFormatter.withFunction(
  (old, next) => RegExp(r'^\d{0,3}([.,]\d?)?$').hasMatch(next.text) ? next : old,
);

/// "−0.4 kg desde el último" bajo el número del peso.
class _WeightDelta extends StatelessWidget {
  const _WeightDelta({super.key, required this.now, this.before});
  final double now;
  final double? before;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final d = before == null ? null : now - before!;
    if (d == null || d.abs() < 0.05) return Muted(d == null ? 'Tu primer registro' : 'Igual que la última vez', size: 12);
    return Text(
      '${d < 0 ? '−' : '+'}${decimal(d.abs())} kg desde la última vez',
      style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: d < 0 ? b.softForeground : b.grays.mutedForeground),
    );
  }
}

/// Campo compacto de medida: etiqueta arriba, número grande y la anterior como pista.
class _MeasureField extends StatelessWidget {
  const _MeasureField({super.key, required this.controller, required this.label, required this.unit, this.previous});
  final TextEditingController controller;
  final String label;
  final String unit;
  final double? previous;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 8, 12, 6),
      decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(16)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            label,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Expanded(
                child: TextField(
                  controller: controller,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  inputFormatters: [measureFormatter],
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  decoration: InputDecoration(
                    isDense: true,
                    contentPadding: const EdgeInsets.only(top: 2),
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    filled: false,
                    hintText: previous == null ? '–' : decimal(previous),
                    hintStyle: TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                      color: g.mutedForeground.withValues(alpha: 0.4),
                    ),
                  ),
                ),
              ),
              Text(
                unit,
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _PhotoSlot extends StatelessWidget {
  const _PhotoSlot({super.key, required this.index, this.image, this.url, required this.onRemove});

  /// Su lugar (0–2), para la llave del botón de quitar.
  final int index;

  /// Una foto nueva (aún en el teléfono) o una ya enviada ([url]).
  final UploadImage? image;
  final String? url;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(18),
        child: image != null ? Image.memory(image!.bytes, fit: BoxFit.cover) : ApiImage(url!),
      ),
      Positioned(
        right: 0,
        top: 0,
        child: Semantics(
          button: true,
          label: 'Quitar foto',
          child: Pressable(
            key: Key('checkin-photo-remove-$index'),
            onTap: onRemove,
            child: Container(
              width: 48,
              height: 48,
              alignment: Alignment.center,
              child: Container(
                width: 28,
                height: 28,
                decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.55), shape: BoxShape.circle),
                child: const Icon(Icons.close_rounded, size: 16, color: Colors.white),
              ),
            ),
          ),
        ),
      ),
    ],
  );
}

/// Hueco para una foto: borde punteado; solo el siguiente libre se puede tocar.
class _EmptySlot extends StatelessWidget {
  const _EmptySlot({required this.enabled, required this.onTap});
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Semantics(
      button: true,
      enabled: enabled,
      label: 'Agregar foto',
      child: Pressable(
        onTap: enabled ? onTap : null,
        child: AnimatedOpacity(
          duration: const Duration(milliseconds: 250),
          opacity: enabled ? 1 : 0.45,
          child: CustomPaint(
            painter: _DashedBorder(color: enabled ? b.fill.withValues(alpha: 0.6) : g.border),
            child: Center(
              child: Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(shape: BoxShape.circle, color: enabled ? b.soft : g.secondary),
                child: Icon(Icons.add_a_photo_rounded, size: 20, color: enabled ? b.softForeground : g.mutedForeground),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DashedBorder extends CustomPainter {
  _DashedBorder({required this.color});
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()..addRRect(RRect.fromRectAndRadius((Offset.zero & size).deflate(1), const Radius.circular(18)));
    final p = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.8
      ..strokeCap = StrokeCap.round;
    for (final m in path.computeMetrics()) {
      for (var d = 0.0; d < m.length; d += 11) {
        canvas.drawPath(m.extractPath(d, d + 5.5), p);
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBorder o) => o.color != color;
}

/// El peso grande: texto real (o la pista en gris) con "kg" al lado, y un campo invisible encima.
class _WeightInput extends StatelessWidget {
  const _WeightInput({required this.controller, required this.focusNode, required this.placeholder, required this.onChanged});
  final TextEditingController controller;
  final FocusNode focusNode;
  final String placeholder;
  final VoidCallback onChanged;

  static const _big = TextStyle(
    fontSize: 60,
    fontWeight: FontWeight.w800,
    letterSpacing: -2.5,
    height: 1.15,
    fontFeatures: [FontFeature.tabularFigures()],
  );

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final empty = controller.text.isEmpty;
    final focused = focusNode.hasFocus;
    return Stack(
      alignment: Alignment.center,
      children: [
        ExcludeSemantics(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // La cifra grande se achica antes que salirse (pantalla angosta, letra grande).
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Row(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Text(
                    empty ? placeholder : controller.text,
                    style: _big.copyWith(color: empty ? g.mutedForeground.withValues(alpha: focused ? 0.2 : 0.35) : g.foreground),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    'kg',
                    style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: g.mutedForeground),
                  ),
                ],
                ),
              ),
              AnimatedContainer(
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOutCubic,
                height: 4,
                width: focused ? 64 : 0,
                decoration: BoxDecoration(gradient: b.heroGradient, borderRadius: BorderRadius.circular(2)),
              ),
            ],
          ),
        ),
        Positioned.fill(
          child: Semantics(
            label: 'Peso en kilos',
            value: controller.text.isEmpty ? null : controller.text,
            child: TextField(
              key: const Key('checkin-weight'),
              controller: controller,
              focusNode: focusNode,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [measureFormatter],
              showCursor: false,
              enableInteractiveSelection: false,
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.transparent, fontSize: 1),
              decoration: const InputDecoration(
                isCollapsed: true,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                filled: false,
                semanticCounterText: '',
              ),
              onChanged: (_) => onChanged(),
            ),
          ),
        ),
      ],
    );
  }
}
