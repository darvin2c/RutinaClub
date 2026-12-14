import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../pro/ai_thread.dart' show listOfJson, safetyFromJson, weekdayName;
import '../../pro/models.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../hilo/hilo.dart';
import 'home.dart' show proHomeProvider;
import 'pro_common.dart';
import 'thread_screen.dart' show editPlanPath;

/// Una propuesta de la IA abierta (dirección B del prototipo, «Ajuste para Lucía»): por qué, en qué
/// se basa, qué cambia y lo que leerá el cliente. El profesional siempre decide.
class ProposalScreen extends ConsumerStatefulWidget {
  const ProposalScreen({super.key, required this.id, this.initial, this.position});
  final String id;

  /// La del mazo, para pintar al instante mientras llega la completa.
  final Proposal? initial;

  /// "1 de 3".
  final String? position;

  @override
  ConsumerState<ProposalScreen> createState() => _ProposalScreenState();
}

class _ProposalScreenState extends ConsumerState<ProposalScreen> {
  late Proposal? _p = widget.initial;
  final _note = TextEditingController();
  final _key = 'app-${DateTime.now().microsecondsSinceEpoch}-${Random().nextInt(1 << 32)}';
  bool _busy = false;
  bool _noteTouched = false;
  String? _gone;
  List<SafetyNote> _blocked = const [];

  /// Ya decidida aquí: aprobada (con la nota que le llegó) o descartada.
  ProposalOutcome? _done;

  @override
  void initState() {
    super.initState();
    _note.text = _p?.clientNote ?? '';
    unawaited(_load());
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final p = await ref.read(servicesProvider).pro.proposal(widget.id);
      if (!mounted) return;
      setState(() {
        _p = p;
        if (!_noteTouched) _note.text = p.clientNote ?? '';
        if (!p.pending) {
          _gone = switch (p.status) {
            'edited_approved' => 'La aprobaste con tus cambios. ${p.firstName} ya lo ve.',
            'approved' || 'auto_applied' => 'Ya está aprobada: ${p.firstName} la ve.',
            'discarded' => 'Se descartó: ${p.firstName} no la verá.',
            'expired' => 'Venció: ya pasó el día para el que era.',
            'superseded' => 'El plan cambió desde que se armó. La IA la vuelve a preparar.',
            _ => 'Ya se decidió.',
          };
        }
      });
    } catch (_) {
      if (mounted && _p == null) setState(() => _gone = 'No pudimos abrir esta propuesta.');
    }
  }

  String _goneText(ApiException e) => switch (e.reason) {
    'EXPIRED' => 'Venció: ya pasó el día para el que era.',
    'SUPERSEDED' => 'El plan cambió desde que se armó. La IA la vuelve a preparar.',
    'NOT_PENDING' => 'Alguien ya la decidió.',
    _ => e.message,
  };

  Future<void> _approve() async {
    final p = _p;
    if (p == null || _busy) return;
    setState(() {
      _busy = true;
      _blocked = const [];
    });
    final note = _note.text.trim();
    try {
      final done = await ref
          .read(servicesProvider)
          .pro
          .approve(p.id, clientNote: note.isEmpty || note == p.clientNote ? null : note, key: _key);
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      ref.invalidate(proHomeProvider);
      setState(() {
        _done = ProposalOutcome(status: done.status, note: done.note ?? (note.isEmpty ? null : note));
        _busy = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      if (e.reason == 'SAFETY_BLOCK') {
        setState(() => _blocked = [for (final w in listOfJson(e.details?['warnings'])) safetyFromJson(w)]);
      } else if (e.status == 409) {
        ref.invalidate(proHomeProvider);
        setState(() => _gone = _goneText(e));
      } else {
        showToast(context, e.message, error: true);
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _busy = false);
      showToast(context, 'No se pudo aprobar. Intenta de nuevo.', error: true);
    }
  }

  Future<void> _discard() async {
    final p = _p;
    if (p == null || _busy) return;
    final choice = await showModalBottomSheet<({String reason, String? note})>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      backgroundColor: context.grays.card,
      builder: (_) => _DiscardSheet(blocked: p.blocked, first: p.firstName),
    );
    if (choice == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref.read(servicesProvider).pro.discard(p.id, reason: choice.reason, note: choice.note);
      if (!mounted) return;
      ref.invalidate(proHomeProvider);
      HapticFeedback.lightImpact();
      showToast(context, p.blocked ? 'Listo: le llega tu nota a ${p.firstName}.' : 'Descartada: ${p.firstName} no la verá.');
      context.pop();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      if (e.status == 409) {
        ref.invalidate(proHomeProvider);
        setState(() => _gone = _goneText(e));
      } else {
        showToast(context, e.message, error: true);
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _busy = false);
      showToast(context, 'No se pudo descartar. Intenta de nuevo.', error: true);
    }
  }

  /// Cambiarla uno mismo: el hilo de ajuste se abre con el borrador en la mesa de trabajo, sin pedirle nada a la IA.
  Future<void> _editByHand() => _edit('', byHand: true);

  /// Pedir un cambio sobre la propuesta: se sigue en un hilo de ajuste con la IA (o a mano, con [byHand]).
  Future<void> _edit(String text, {bool byHand = false}) async {
    final p = _p;
    if (p == null || _busy) return;
    setState(() => _busy = true);
    try {
      final thread = await ref.read(servicesProvider).pro.editProposal(p.id);
      if (!mounted) return;
      setState(() => _busy = false);
      await (byHand ? context.push(editPlanPath(thread)) : context.push('/pro/hilo?id=$thread', extra: text.trim()));
      if (mounted) unawaited(_load());
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      e.status == 409 ? setState(() => _gone = _goneText(e)) : showToast(context, e.message, error: true);
    } catch (_) {
      if (!mounted) return;
      setState(() => _busy = false);
      showToast(context, 'No se pudo abrir. Intenta de nuevo.', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = _p;
    final g = context.grays;
    if (p == null) {
      return Scaffold(
        appBar: const ProAppBar(title: 'Propuesta'),
        body: _gone == null
            ? const Center(child: CircularProgressIndicator())
            : Center(child: Muted(_gone!, size: 15)),
      );
    }
    final first = p.firstName;
    final who = p.kind == 'Pedido de cambio' ? 'Pedido de $first' : '${p.kind} para $first';
    final subtitle = _done != null
        ? 'Aprobado'
        : _gone != null
        ? 'Ya no está pendiente'
        : [
            p.request != null ? 'Lo pidió $first ${p.age}' : 'Propuesto por la IA ${p.age}',
            ?widget.position,
          ].join(' · ');
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: ProAppBar(title: who, subtitle: subtitle),
      body: ListView(
        key: const Key('proposal'),
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
        children: [
          if (p.request != null) ...[
            OtherBubble(name: p.clientName, text: p.request!, time: '$first · ${p.age}'),
            const SizedBox(height: 18),
          ],
          AiMessage(
            children: [
              Text.rich(
                TextSpan(
                  style: TextStyle(fontSize: 16, height: 1.45, color: g.foreground),
                  children: [
                    TextSpan(text: p.title.isEmpty ? p.reason : p.title, style: const TextStyle(fontWeight: FontWeight.w800)),
                    if (p.why != null && p.why!.isNotEmpty) TextSpan(text: '. ${p.why}'),
                  ],
                ),
              ),
              // Lo que pidió ya está arriba en su burbuja: no se repite como cita.
              if (p.evidence.where((e) => p.request == null || e.kind != EvidenceKind.quote || !e.text.contains(p.request!)).toList()
                  case final ev when ev.isNotEmpty)
                _EvidenceCard(items: ev),
              if (p.warnings.isNotEmpty) SafetyList(p.warnings),
            ],
          ),
          const SizedBox(height: 18),
          if (p.blocked)
            _RiskCard(first: first)
          else ...[
            _ChangesCard(proposal: p, seen: _done != null),
            // También se cambia a mano, fila por fila, sin conversar con la IA.
            if (_done == null && _gone == null)
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: TextButton.icon(
                    key: const Key('proposal-edit-hand'),
                    onPressed: _busy ? null : _editByHand,
                    icon: const Icon(Icons.edit_outlined, size: 19),
                    label: const Text('Editar a mano', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                  ),
                ),
              ),
          ],
          if (_blocked.isNotEmpty) ...[
            const SizedBox(height: 14),
            SafetyList(_blocked, key: const Key('proposal-safety')),
            const SizedBox(height: 6),
            const Muted('La seguridad no deja aprobarla así. Pide un cambio abajo o descártala.', size: 14),
          ],
          const SizedBox(height: 18),
          if (_done != null) ...[
            _ApprovedCard(proposal: p),
            if (_done!.note != null && _done!.note!.isNotEmpty) ...[
              const SizedBox(height: 18),
              AiMessage(
                text: 'Le avisé a $first con esta nota:',
                children: [_NoteQuote(text: _done!.note!)],
              ),
            ],
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ActionChip(
                  key: const Key('proposal-home'),
                  label: const Text('Volver al inicio'),
                  onPressed: () => context.canPop() ? context.pop() : context.go('/pro'),
                ),
              ],
            ),
          ] else if (_gone != null)
            Surface(
              key: const Key('proposal-gone'),
              child: Row(
                children: [
                  Icon(Icons.info_outline_rounded, color: g.mutedForeground),
                  const SizedBox(width: 12),
                  Expanded(child: Text(_gone!, style: const TextStyle(fontSize: 15, height: 1.35))),
                ],
              ),
            )
          else if (!p.blocked) ...[
            Eyebrow('Lo que leerá $first'),
            const SizedBox(height: 8),
            TextField(
              key: const Key('proposal-note'),
              controller: _note,
              minLines: 2,
              maxLines: 6,
              onChanged: (_) => _noteTouched = true,
              style: const TextStyle(fontSize: 15.5, height: 1.4),
              decoration: InputDecoration(
                hintText: 'Una nota para $first (opcional)',
                filled: true,
                fillColor: g.card,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide(color: g.border)),
                enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide(color: g.border)),
              ),
            ),
          ],
        ],
      ),
      bottomNavigationBar: _done != null || _gone != null
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (!p.blocked) ...[
                      ThreadComposer(hint: 'Responde o pide un cambio…', enabled: !_busy, onSend: _edit),
                      const SizedBox(height: 10),
                    ],
                    Row(
                      children: [
                        Expanded(
                          flex: p.blocked ? 1 : 2,
                          child: OutlinedButton(
                            key: const Key('proposal-discard'),
                            onPressed: _busy ? null : _discard,
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size.fromHeight(54),
                              foregroundColor: g.foreground,
                              side: BorderSide(color: g.border),
                              shape: const StadiumBorder(),
                              textStyle: TextStyle(fontFamily: Theme.of(context).textTheme.bodyMedium?.fontFamily, fontSize: 16, fontWeight: FontWeight.w800),
                            ),
                            // Una línea: con letra grande se achica, no se parte ("Descart-ar").
                            child: FittedBox(fit: BoxFit.scaleDown, child: Text(p.blocked ? 'Cerrar con una nota' : 'Descartar', maxLines: 1)),
                          ),
                        ),
                        if (!p.blocked) ...[
                          const SizedBox(width: 10),
                          Expanded(
                            flex: 3,
                            child: BrandButton(key: const Key('proposal-approve'), label: 'Aprobar', busy: _busy, onTap: _approve),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
    );
  }
}

/// "En qué se basa": las series que no hizo, lo que dijo, su ficha.
class _EvidenceCard extends StatelessWidget {
  const _EvidenceCard({required this.items});
  final List<Evidence> items;

  static IconData _icon(EvidenceKind k) => switch (k) {
    EvidenceKind.sets || EvidenceKind.stall || EvidenceKind.easy => Icons.fitness_center_rounded,
    EvidenceKind.quote => Icons.chat_bubble_outline_rounded,
    EvidenceKind.profile => Icons.description_outlined,
    EvidenceKind.adherence => Icons.event_available_rounded,
    EvidenceKind.weight => Icons.monitor_weight_outlined,
    EvidenceKind.food => Icons.restaurant_rounded,
  };

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Container(
      key: const Key('evidence'),
      decoration: BoxDecoration(color: g.card, borderRadius: BorderRadius.circular(22)),
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) Divider(height: 1, indent: 16, endIndent: 16, color: g.border.withValues(alpha: 0.7)),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Icon(_icon(items[i].kind), size: 20, color: g.mutedForeground),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (items[i].title != null) ...[
                          Text(items[i].title!, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
                          const SizedBox(height: 2),
                          Muted(items[i].text, size: 14),
                        ] else
                          Text(items[i].text, style: const TextStyle(fontSize: 15, height: 1.4)),
                        if (items[i].chips.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              for (final c in items[i].chips)
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                  decoration: BoxDecoration(
                                    color: c.ok ? context.brand.successSoft : context.brand.dangerSoft,
                                    borderRadius: BorderRadius.circular(9),
                                  ),
                                  child: Text(
                                    c.label,
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: c.ok ? context.brand.success : context.brand.danger,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// El borrador de la propuesta: cada fila que cambia, ahora y propuesta; el resto queda igual.
class _ChangesCard extends StatelessWidget {
  const _ChangesCard({required this.proposal, required this.seen});
  final Proposal proposal;
  final bool seen;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final p = proposal;
    final date = p.date;
    final scope = p.scope ?? p.plan;
    return DashedBorder(
      child: Container(
        key: const Key('proposal-changes'),
        color: g.card,
        padding: const EdgeInsets.fromLTRB(18, 16, 18, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Eyebrow('Borrador · $scope', dot: true),
            const SizedBox(height: 8),
            Row(
              children: [
                Icon(seen ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 17, color: g.mutedForeground),
                const SizedBox(width: 7),
                Flexible(child: Muted(seen ? '${p.firstName} ya lo ve' : '${p.firstName} aún no lo ve', size: 14)),
              ],
            ),
            const SizedBox(height: 14),
            for (final c in p.changes) ...[
              _ChangeRow(change: c),
              const SizedBox(height: 8),
            ],
            if (p.changes.isEmpty) const Muted('Sin cambios en las filas.', size: 14),
            const SizedBox(height: 4),
            Row(
              children: [
                Icon(date != null ? Icons.today_rounded : Icons.check_rounded, size: 17, color: g.mutedForeground),
                const SizedBox(width: 8),
                Expanded(
                  child: Muted(
                    date != null
                        ? 'Solo por el ${weekdayName(date.weekday)} ${date.day}: después vuelve su plan normal'
                        : 'El resto de $scope queda igual',
                    size: 14,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _ChangeRow extends StatelessWidget {
  const _ChangeRow({required this.change});
  final ProposalChange change;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final before = change.before;
    final after = change.after;
    String detail(DraftRow r) => [r.amount, if (r.restS != null) '${r.restS} s'].where((s) => s.isNotEmpty).join(' · ');
    return ClipRRect(
      borderRadius: BorderRadius.circular(14),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: Container(
                padding: const EdgeInsets.fromLTRB(12, 10, 10, 10),
                color: g.secondary.withValues(alpha: 0.6),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Eyebrow('Ahora'),
                    const SizedBox(height: 6),
                    if (before == null)
                      const Muted('—', size: 15)
                    else ...[
                      Text(
                        before.name,
                        style: TextStyle(
                          fontSize: 15,
                          color: g.mutedForeground,
                          decoration: TextDecoration.lineThrough,
                          decorationColor: g.mutedForeground,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Muted(detail(before), size: 13.5),
                    ],
                  ],
                ),
              ),
            ),
            Expanded(
              child: Container(
                padding: const EdgeInsets.fromLTRB(12, 10, 10, 10),
                color: b.fill.withValues(alpha: b.dark ? 0.18 : 0.08),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Eyebrow(after == null ? 'Se quita' : 'Propuesta'),
                    const SizedBox(height: 6),
                    if (after != null) ...[
                      Text(after.name, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: g.foreground)),
                      const SizedBox(height: 2),
                      Muted(detail(after), size: 13.5),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Una alarma (dolor de pecho, desmayo…): nada se ajusta solo; se le escribe.
class _RiskCard extends StatelessWidget {
  const _RiskCard({required this.first});
  final String first;

  @override
  Widget build(BuildContext context) => Container(
    key: const Key('proposal-risk'),
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(color: context.brand.warningSoft, borderRadius: BorderRadius.circular(20)),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(Icons.warning_amber_rounded, color: context.brand.warning),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            'Señal de alarma: la IA no propone ningún cambio. Escríbele a $first y ciérrala con una nota; '
            'si hace falta, que consulte a un médico antes de seguir.',
            style: const TextStyle(fontSize: 15, height: 1.4),
          ),
        ),
      ],
    ),
  );
}

class _ApprovedCard extends StatelessWidget {
  const _ApprovedCard({required this.proposal});
  final Proposal proposal;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final p = proposal;
    final first = p.changes.isEmpty ? null : p.changes.first.after;
    final date = p.date;
    final when = date != null ? 'solo el ${weekdayName(date.weekday)} ${date.day}' : 'desde hoy';
    return Semantics(
      container: true,
      liveRegion: true,
      child: Container(
        key: const Key('proposal-approved'),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: b.dark ? context.brand.success.withValues(alpha: 0.22) : context.brand.successSoft,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: context.brand.success.withValues(alpha: 0.8), width: 1.5),
        ),
        child: Row(
          children: [
            Container(
              width: 46,
              height: 46,
              decoration: BoxDecoration(color: context.brand.success, shape: BoxShape.circle),
              child: const Icon(Icons.check_rounded, color: Colors.white, size: 26),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Aprobado por ti', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: g.foreground)),
                  const SizedBox(height: 2),
                  Text(
                    [if (first != null) '${first.name} ${first.amount}'.trim(), when].join(' · '),
                    style: TextStyle(fontSize: 14.5, height: 1.35, fontWeight: FontWeight.w600, color: g.mutedForeground),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NoteQuote extends StatelessWidget {
  const _NoteQuote({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
    decoration: BoxDecoration(color: context.grays.card, borderRadius: BorderRadius.circular(20)),
    child: Text(text, style: const TextStyle(fontSize: 15.5, height: 1.45)),
  );
}

/// Por qué se descarta (para medir) o, con una alarma, la nota con la que se cierra.
class _DiscardSheet extends StatefulWidget {
  const _DiscardSheet({required this.blocked, required this.first});
  final bool blocked;
  final String first;

  @override
  State<_DiscardSheet> createState() => _DiscardSheetState();
}

class _DiscardSheetState extends State<_DiscardSheet> {
  String _reason = 'no_aplica';
  final _note = TextEditingController();

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final options = const [('no_aplica', 'No aplica'), ('ya_lo_hice', 'Ya lo hice yo'), ('otro', 'Otra razón')];
    return Padding(
      padding: EdgeInsets.fromLTRB(22, 0, 22, 16 + MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              widget.blocked ? 'Ciérrala con una nota' : '¿Por qué la descartas?',
              style: RcFont.title(24, color: g.foreground),
            ),
            const SizedBox(height: 6),
            Muted(
              widget.blocked ? 'Le llega a ${widget.first}. Si no escribes nada: «Te escribo por el chat.»' : '${widget.first} no la verá.',
              size: 14.5,
            ),
            const SizedBox(height: 16),
            if (!widget.blocked)
              for (final (value, label) in options) ...[
                _ReasonTile(
                  key: Key('discard-$value'),
                  label: label,
                  selected: _reason == value,
                  onTap: () => setState(() => _reason = value),
                ),
                const SizedBox(height: 8),
              ],
            if (widget.blocked || _reason == 'otro') ...[
              const SizedBox(height: 4),
              TextField(
                key: const Key('discard-note'),
                controller: _note,
                minLines: 2,
                maxLines: 4,
                autofocus: widget.blocked,
                decoration: InputDecoration(hintText: widget.blocked ? 'Te escribo por el chat.' : 'Cuéntale a la IA por qué (opcional)'),
              ),
              const SizedBox(height: 12),
            ],
            const SizedBox(height: 6),
            BrandButton(
              key: const Key('discard-confirm'),
              label: widget.blocked ? 'Cerrar y avisarle' : 'Descartar',
              onTap: () {
                final note = _note.text.trim();
                Navigator.pop(context, (reason: widget.blocked ? 'otro' : _reason, note: note.isEmpty ? null : note));
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _ReasonTile extends StatelessWidget {
  const _ReasonTile({super.key, required this.label, required this.selected, required this.onTap});
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Semantics(
      button: true,
      selected: selected,
      child: Pressable(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
          decoration: BoxDecoration(
            color: g.card,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: selected ? g.foreground : g.border, width: selected ? 2 : 1),
          ),
          child: Row(
            children: [
              Expanded(child: Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
              if (selected) Icon(Icons.check_rounded, color: g.foreground),
            ],
          ),
        ),
      ),
    );
  }
}
