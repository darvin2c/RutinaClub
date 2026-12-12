// Editar el borrador a mano (dirección B, «Mesa de trabajo»): buscar en el catálogo para agregar o cambiar, la
// hoja de un día o una comida, y el aviso con «Deshacer». Nada de esto pasa por la IA.

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart' hide Stepper;

import '../../core/theme/app_theme.dart';
import '../../pro/models.dart';
import '../common.dart';
import '../fx/kit.dart';
import 'hilo.dart';

/// Lo que se puede hacer a mano con el borrador. Sin esto (asignado, o la IA trabajando), se ve y no se toca.
class DraftActions {
  const DraftActions({
    required this.onRemove,
    required this.onAdd,
    required this.onMove,
    required this.onSection,
    required this.onAddSection,
    required this.onSearch,
  });

  /// Quitar una fila (deslizar o «Quitar» en la fila abierta).
  final void Function(DraftRow row) onRemove;

  /// Agregar al final de un día o una comida (abre el catálogo).
  final void Function(DraftSection section) onAdd;

  /// La fila en su lugar final dentro de su sección.
  final void Function(DraftRow row, int index) onMove;

  /// Abre la hoja del día o la comida (nombre, día de la semana u hora, quitar).
  final void Function(DraftSection section) onSection;
  final VoidCallback onAddSection;

  /// Busca otro del catálogo para cambiar la fila abierta.
  final Future<Alternative?> Function(DraftRow row) onSearch;
}

/// «Editar» / «Listo» en la cabecera del borrador.
class EditToggle extends StatelessWidget {
  const EditToggle({super.key, required this.on, required this.onTap});
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      button: true,
      toggled: on,
      label: on ? 'Listo, dejar de editar' : 'Editar el borrador a mano',
      onTap: onTap,
      excludeSemantics: true,
      child: Material(
        color: on ? b.fill : b.soft.withValues(alpha: b.dark ? 0.35 : 0.8),
        shape: const StadiumBorder(),
        child: InkWell(
          key: const Key('draft-edit'),
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 40),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 14, 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(on ? Icons.check_rounded : Icons.edit_rounded, size: 18, color: on ? Colors.white : b.primary),
                  const SizedBox(width: 6),
                  Text(
                    on ? 'Listo' : 'Editar',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: on ? Colors.white : b.primary),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// «+ Agregar ejercicio» al pie de un día, o «+ Agregar día» al pie del borrador.
class AddLine extends StatelessWidget {
  const AddLine({super.key, required this.label, required this.onTap, this.big = false});
  final String label;
  final VoidCallback onTap;
  final bool big;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, big ? 10 : 2, 16, big ? 16 : 4),
      child: DashedBorder(
        radius: 14,
        color: b.fill.withValues(alpha: 0.7),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(14),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: big ? 52 : 46),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.add_rounded, size: 20, color: b.primary),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(label, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: b.primary)),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// El aviso de un cambio a mano, con «Deshacer». Va donde la barra de cambios, sobre el campo de escribir.
class UndoSnack extends StatelessWidget {
  const UndoSnack({super.key, required this.text, required this.onUndo});
  final String text;
  final VoidCallback onUndo;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      liveRegion: true,
      container: true,
      child: Container(
        key: const Key('undo-snack'),
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.only(left: 16, right: 4),
        decoration: BoxDecoration(color: inkOf(context), borderRadius: BorderRadius.circular(16)),
        child: Row(
          children: [
            const Icon(Icons.check_circle_rounded, color: Colors.white, size: 20),
            const SizedBox(width: 10),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(text, style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700, height: 1.3)),
              ),
            ),
            TextButton(
              key: const Key('undo-snack-action'),
              onPressed: () {
                HapticFeedback.lightImpact();
                onUndo();
              },
              child: Text(
                'Deshacer',
                style: TextStyle(color: Color.lerp(b.fill, Colors.white, 0.55), fontSize: 15.5, fontWeight: FontWeight.w800),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Buscar en el catálogo del espacio para agregar o cambiar. Lo que no le conviene al cliente sale al final, con
/// el motivo. null si se cerró sin elegir.
Future<Alternative?> showCatalogPicker(
  BuildContext context, {
  required String title,
  required bool diet,
  required Future<List<Alternative>> Function(String q) search,
  String? current,
}) => showModalBottomSheet<Alternative>(
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  backgroundColor: context.grays.card,
  builder: (_) => _CatalogPicker(title: title, diet: diet, search: search, current: current),
);

class _CatalogPicker extends StatefulWidget {
  const _CatalogPicker({required this.title, required this.diet, required this.search, this.current});
  final String title;
  final bool diet;
  final Future<List<Alternative>> Function(String q) search;

  /// El que ya está (al cambiar): no se ofrece.
  final String? current;

  @override
  State<_CatalogPicker> createState() => _CatalogPickerState();
}

class _CatalogPickerState extends State<_CatalogPicker> {
  final _q = TextEditingController();
  Timer? _wait;
  List<Alternative>? _found;
  bool _failed = false;
  var _asked = 0;

  @override
  void initState() {
    super.initState();
    unawaited(_load(''));
  }

  @override
  void dispose() {
    _wait?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _changed(String text) {
    _wait?.cancel();
    _wait = Timer(const Duration(milliseconds: 250), () => _load(text.trim()));
  }

  Future<void> _load(String q) async {
    final n = ++_asked;
    try {
      final list = await widget.search(q);
      if (!mounted || n != _asked) return;
      setState(() {
        _found = [for (final a in list) if (a.id != widget.current) a];
        _failed = false;
      });
    } catch (_) {
      if (mounted && n == _asked) setState(() => _failed = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final mq = MediaQuery.of(context);
    final room = mq.size.height - mq.viewInsets.bottom - mq.padding.top - 48;
    final height = room <= 0 ? 0.0 : (mq.size.height * 0.82).clamp(0.0, room).toDouble();
    final found = _found;
    return Padding(
      padding: EdgeInsets.only(bottom: mq.viewInsets.bottom),
      child: SizedBox(
        height: height,
        child: Column(
          key: const Key('catalog-picker'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 0, 22, 2),
              child: Text(widget.title, style: RcFont.title(22, color: g.foreground)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 0, 22, 0),
              child: Muted(widget.diet ? 'De las Tablas Peruanas, con su porción casera.' : 'De tu catálogo de ejercicios.', size: 14),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
              child: TextField(
                key: const Key('catalog-search'),
                controller: _q,
                autofocus: true,
                onChanged: _changed,
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search_rounded),
                  hintText: widget.diet ? 'Buscar alimento' : 'Buscar ejercicio o músculo',
                ),
              ),
            ),
            Expanded(
              child: _failed
                  ? const Padding(
                      padding: EdgeInsets.all(24),
                      child: Notice(icon: Icons.cloud_off_rounded, text: 'No pudimos buscar en el catálogo.'),
                    )
                  : found == null
                  ? const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 4))
                  : found.isEmpty
                  ? Padding(
                      padding: const EdgeInsets.all(24),
                      child: Muted('No encontramos «${_q.text.trim()}» en tu catálogo.', size: 15, align: TextAlign.center),
                    )
                  : ListView.separated(
                      key: const Key('catalog-results'),
                      padding: EdgeInsets.fromLTRB(8, 0, 8, 12 + mq.padding.bottom),
                      itemCount: found.length,
                      separatorBuilder: (_, _) => Divider(height: 1, indent: 14, endIndent: 14, color: g.border.withValues(alpha: 0.6)),
                      itemBuilder: (_, i) => _result(found[i]),
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _result(Alternative a) {
    final b = context.brand;
    final caution = a.caution;
    return Semantics(
      button: true,
      label: [a.name, a.detail, if (caution != null) 'Ojo: $caution'].whereType<String>().join('. '),
      onTap: () => Navigator.of(context).pop(a),
      excludeSemantics: true,
      child: InkWell(
        key: Key('pick-${a.name}'),
        borderRadius: BorderRadius.circular(14),
        onTap: () => Navigator.of(context).pop(a),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(a.name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, height: 1.25)),
                    if (a.detail != null) ...[const SizedBox(height: 2), Muted(a.detail!, size: 14)],
                    if (caution != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(Icons.warning_amber_rounded, size: 17, color: b.dark ? Colors.white : b.warning),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                caution,
                                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: b.dark ? Colors.white : b.warning),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Icon(Icons.add_circle_outline_rounded, color: b.primary),
            ],
          ),
        ),
      ),
    );
  }
}

/// Lo que se eligió en la hoja de un día o una comida.
class SectionEdit {
  const SectionEdit({this.name, this.weekday = const Keep(), this.time, this.remove = false});
  final String? name;
  final Change<int> weekday;
  final String? time;
  final bool remove;

  bool get isEmpty => name == null && weekday is Keep && time == null && !remove;
}

const _weekdayShort = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const _weekdayLong = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/// La hoja de un día (nombre y día de la semana) o una comida (nombre y hora), con «Quitar».
Future<SectionEdit?> showSectionSheet(
  BuildContext context, {
  required DraftSection section,
  required List<DraftSection> all,
  required bool diet,
  bool creating = false,
}) => showModalBottomSheet<SectionEdit>(
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  backgroundColor: context.grays.card,
  builder: (_) => _SectionSheet(section: section, all: all, diet: diet, creating: creating),
);

/// Una comida nueva: su nombre y su hora antes de crearla (la API no inventa el nombre de una comida). La hora que
/// se propone es la del medio del hueco más largo entre comidas (o hasta las 22:00), en media hora.
Future<SectionEdit?> showNewMealSheet(BuildContext context, {required List<DraftSection> all}) {
  int minutes(String? t) {
    final p = (t ?? '').split(':');
    return (int.tryParse(p.first) ?? 0) * 60 + (p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0);
  }

  final times = [for (final s in all) if (s.time != null) minutes(s.time)]..sort();
  var at = 16 * 60;
  if (times.isNotEmpty) {
    final ends = [...times, if (times.last < 22 * 60) 22 * 60];
    var gap = -1;
    for (var i = 1; i < ends.length; i++) {
      if (ends[i] - ends[i - 1] > gap) {
        gap = ends[i] - ends[i - 1];
        at = ends[i - 1] + gap ~/ 2;
      }
    }
  }
  final rounded = (at - at % 30).clamp(0, 23 * 60 + 30);
  final time = '${(rounded ~/ 60).toString().padLeft(2, '0')}:${(rounded % 60).toString().padLeft(2, '0')}';
  return showSectionSheet(
    context,
    section: DraftSection(title: 'Comida nueva', rows: const [], name: '', time: time),
    all: all,
    diet: true,
    creating: true,
  );
}

class _SectionSheet extends StatefulWidget {
  const _SectionSheet({required this.section, required this.all, required this.diet, this.creating = false});
  final DraftSection section;
  final List<DraftSection> all;
  final bool diet;

  /// Una comida nueva: se guarda con nombre y hora, y no hay nada que quitar.
  final bool creating;

  @override
  State<_SectionSheet> createState() => _SectionSheetState();
}

class _SectionSheetState extends State<_SectionSheet> {
  late final String _name0 = widget.section.name ?? widget.section.title.split(' · ').first;
  late final _name = TextEditingController(text: _name0);
  late int? _weekday = widget.section.weekday;
  late int _minutes = _parse(widget.section.time);

  static int _parse(String? t) {
    final p = (t ?? '12:00').split(':');
    return ((int.tryParse(p.first) ?? 12) * 60 + (p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0)).clamp(0, 23 * 60 + 45);
  }

  static String _hhmm(int m) => '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  SectionEdit get _result {
    final name = _name.text.trim();
    final time = _hhmm(_minutes);
    if (widget.creating) return name.isEmpty ? const SectionEdit() : SectionEdit(name: name, time: time);
    return SectionEdit(
      name: name.isNotEmpty && name != _name0 ? name : null,
      weekday: !widget.diet && _weekday != widget.section.weekday ? SetTo(_weekday) : const Keep(),
      time: widget.diet && time != _hhmm(_parse(widget.section.time)) ? time : null,
    );
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final mq = MediaQuery.of(context);
    final last = widget.all.length <= 1;
    final other = !widget.diet && _weekday != null && _weekday != widget.section.weekday
        ? widget.all.where((s) => s.key != widget.section.key && s.weekday == _weekday).firstOrNull
        : null;
    final what = widget.diet ? 'esta comida' : 'este día';
    return Padding(
      padding: EdgeInsets.only(bottom: mq.viewInsets.bottom),
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + mq.padding.bottom),
        child: Column(
          key: const Key('section-sheet'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(widget.section.title, style: RcFont.title(22, color: g.foreground)),
            const SizedBox(height: 14),
            TextField(
              key: const Key('section-name'),
              controller: _name,
              autofocus: widget.creating,
              maxLength: 40,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(labelText: 'Nombre', counterText: '', hintText: widget.diet ? 'Merienda' : 'Piernas'),
              onChanged: (_) => setState(() {}),
            ),
            const SizedBox(height: 16),
            if (widget.diet) ...[
              Align(
                alignment: Alignment.centerLeft,
                child: SizedBox(
                  width: 190,
                  child: Stepper(
                    key: const Key('section-time'),
                    label: 'Hora',
                    value: _hhmm(_minutes),
                    onMinus: _minutes >= 15 ? () => setState(() => _minutes -= 15) : null,
                    onPlus: _minutes <= 23 * 60 + 30 ? () => setState(() => _minutes += 15) : null,
                  ),
                ),
              ),
            ] else ...[
              Muted('Día de la semana', size: 14),
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (var d = 1; d <= 7; d++)
                    ChoiceChip(
                      key: Key('weekday-$d'),
                      label: Text(_weekdayShort[d - 1], semanticsLabel: _weekdayLong[d - 1]),
                      selected: _weekday == d,
                      onSelected: (_) => setState(() => _weekday = d),
                    ),
                  ChoiceChip(
                    key: const Key('weekday-none'),
                    label: const Text('Sin día fijo'),
                    selected: _weekday == null,
                    onSelected: (_) => setState(() => _weekday = null),
                  ),
                ],
              ),
              if (other != null) ...[
                const SizedBox(height: 8),
                Muted(
                  'El ${_weekdayLong[_weekday! - 1]} ya es del ${other.name ?? other.title.split(' · ').first}: '
                  '${widget.section.weekday == null ? 'queda sin día fijo' : 'pasa al ${_weekdayLong[widget.section.weekday! - 1]}'}.',
                  size: 14,
                ),
              ],
            ],
            const SizedBox(height: 20),
            BrandButton(
              key: const Key('section-save'),
              label: widget.creating ? 'Agregar la comida' : 'Guardar',
              onTap: _result.isEmpty ? null : () => Navigator.of(context).pop(_result),
            ),
            if (!widget.creating) ...[
            const SizedBox(height: 8),
            TextButton.icon(
              key: const Key('section-remove'),
              onPressed: last ? null : () => Navigator.of(context).pop(const SectionEdit(remove: true)),
              icon: Icon(Icons.delete_outline_rounded, color: last ? g.border : b.danger),
              label: Text(
                last ? 'Es ${widget.diet ? 'la única comida' : 'el único día'}: no se puede quitar' : 'Quitar $what${widget.section.rows.isEmpty ? '' : ' y lo que tiene'}',
                textAlign: TextAlign.center,
                style: TextStyle(fontWeight: FontWeight.w800, color: last ? g.mutedForeground : b.danger),
              ),
            ),
            ],
          ],
        ),
      ),
    );
  }
}
