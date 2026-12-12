import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import '../../pro/models.dart';
import '../common.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart' show SkeletonRows;
import 'lists.dart' show proClientsProvider;

String _fold(String s) {
  const from = 'áéíóúüñ';
  const to = 'aeiouun';
  return [for (final ch in s.toLowerCase().split('')) from.contains(ch) ? to[from.indexOf(ch)] : ch].join();
}

/// Elegir para quién (Crear con IA): con buscador, sin tildes. Con [multi], varios (un plan para cada uno)
/// y [allowed] deja fuera a quienes esta persona no puede armarles ese plan. null si se cerró sin elegir.
Future<List<ClientPick>?> showClientPicker(BuildContext context, {bool multi = false, bool Function(ClientRow)? allowed}) =>
    showModalBottomSheet<List<ClientPick>>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      backgroundColor: context.grays.card,
      builder: (_) => _ClientPicker(multi: multi, allowed: allowed),
    );

/// Cuántos a la vez en «varios clientes» (lo que acepta `POST /api/ai/threads/batch`).
const maxPicks = 20;

class _ClientPicker extends ConsumerStatefulWidget {
  const _ClientPicker({required this.multi, this.allowed});
  final bool multi;
  final bool Function(ClientRow)? allowed;

  @override
  ConsumerState<_ClientPicker> createState() => _ClientPickerState();
}

class _ClientPickerState extends ConsumerState<_ClientPicker> {
  final _q = TextEditingController();
  final _chosen = <String, ClientRow>{};

  @override
  void initState() {
    super.initState();
    _q.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  void _done(List<ClientRow> rows) => Navigator.of(context).pop([for (final c in rows) ClientPick(id: c.id, name: c.name)]);

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final all = ref.watch(proClientsProvider);
    final q = _fold(_q.text.trim());
    final mq = MediaQuery.of(context);
    // Con el teclado abierto, lo que queda bajo la barra de estado (y un margen para el asa).
    final room = mq.size.height - mq.viewInsets.bottom - mq.padding.top - 48;
    final height = room <= 0 ? 0.0 : (mq.size.height * 0.78).clamp(0.0, room).toDouble();
    final note = widget.multi
        ? const Padding(
            padding: EdgeInsets.fromLTRB(14, 0, 14, 8),
            child: Muted('Un plan para cada uno, con su ficha: cada uno se revisa y se aprueba aparte.', size: 14.5),
          )
        : null;
    return Padding(
      padding: EdgeInsets.only(bottom: mq.viewInsets.bottom),
      child: SizedBox(
        height: height,
        child: Column(
          key: const Key('client-picker'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 0, 22, 4),
              child: Text(widget.multi ? '¿Para quiénes?' : '¿Para quién?', style: RcFont.title(22, color: g.foreground)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
              child: TextField(
                key: const Key('client-picker-search'),
                controller: _q,
                textInputAction: TextInputAction.search,
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: 'Buscar por nombre'),
              ),
            ),
            Expanded(
              child: switch (all) {
                AsyncData(:final value) => () {
                  final rows = [
                    for (final c in value)
                      if (q.isEmpty || _fold(c.name).contains(q)) c,
                  ];
                  if (rows.isEmpty) {
                    return const Padding(padding: EdgeInsets.all(24), child: Muted('Nadie con ese nombre.', size: 15, align: TextAlign.center));
                  }
                  // La nota va con la lista (se desplaza con ella): con letra grande no le quita lugar.
                  final lead = note == null || q.isNotEmpty ? 0 : 1;
                  return ListView.separated(
                    padding: const EdgeInsets.fromLTRB(8, 0, 8, 12),
                    itemCount: rows.length + lead,
                    separatorBuilder: (_, i) => i < lead
                        ? const SizedBox.shrink()
                        : Divider(height: 1, indent: 66, color: g.border.withValues(alpha: 0.6)),
                    itemBuilder: (_, i) => i < lead ? note! : _row(rows[i - lead]),
                  );
                }(),
                AsyncError() => const Padding(
                  padding: EdgeInsets.all(24),
                  child: Notice(icon: Icons.cloud_off_rounded, text: 'No pudimos cargar tus clientes.'),
                ),
                _ => const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 4)),
              },
            ),
            if (widget.multi)
              Padding(
                padding: EdgeInsets.fromLTRB(16, 8, 16, 12 + MediaQuery.paddingOf(context).bottom),
                child: BrandButton(
                  key: const Key('client-picker-done'),
                  label: _chosen.length < 2
                      ? 'Elige dos o más'
                      : 'Armar para ${_chosen.length}${_chosen.length >= maxPicks ? ' (el máximo)' : ''}',
                  icon: Icons.auto_awesome_rounded,
                  onTap: _chosen.length < 2 ? null : () => _done(_chosen.values.toList()),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _row(ClientRow c) {
    final ok = widget.allowed?.call(c) ?? true;
    final on = _chosen.containsKey(c.id);
    final b = context.brand;
    void toggle() => setState(() {
      if (on) {
        _chosen.remove(c.id);
      } else if (_chosen.length < maxPicks) {
        _chosen[c.id] = c;
      }
    });
    return Semantics(
      button: true,
      enabled: ok,
      selected: widget.multi ? on : null,
      label: ok ? c.name : '${c.name}. No puedes armarle este plan',
      onTap: !ok ? null : (widget.multi ? toggle : () => _done([c])),
      excludeSemantics: true,
      child: InkWell(
        key: Key('pick-${c.id}'),
        borderRadius: BorderRadius.circular(14),
        onTap: !ok ? null : (widget.multi ? toggle : () => _done([c])),
        child: Opacity(
          opacity: ok ? 1 : 0.45,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(10, 10, 10, 10),
            child: Row(
              children: [
                PersonAvatar(name: c.name, size: 42),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(c.name, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                      Muted(ok ? c.detail : 'Este plan lo arma otra persona del equipo', size: 14, maxLines: 2),
                    ],
                  ),
                ),
                if (widget.multi) ...[
                  const SizedBox(width: 8),
                  Icon(on ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: on ? b.primary : context.grays.mutedForeground),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
