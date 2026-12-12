import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';

/// Pedir un cambio para hoy (docs/API-IA.md §7): el profesional lo revisa antes de que cambie el
/// plan. El cliente nunca ve la alternativa de la IA mientras espera, solo quién decide.

const _kinds = [
  ('equipment', 'No tengo el equipo', Icons.fitness_center_rounded),
  ('pain', 'Me duele algo', Icons.warning_amber_rounded),
  ('time', 'Tengo menos tiempo', Icons.schedule_rounded),
  ('other', 'Otra cosa', Icons.edit_outlined),
];

const _hints = {
  'equipment': 'Hoy entreno en casa, no tengo barra. Tengo mancuernas de 6 y 10 kg.',
  'pain': 'Me molesta la rodilla derecha al bajar.',
  'time': 'Hoy solo tengo 30 minutos.',
  'other': 'Cuéntale qué necesitas hoy.',
};

Future<void> showChangeRequest(BuildContext context, {required String professional}) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  showDragHandle: true,
  backgroundColor: context.grays.card,
  builder: (_) => _ChangeSheet(professional: professional),
);

class _ChangeSheet extends ConsumerStatefulWidget {
  const _ChangeSheet({required this.professional});
  final String professional;

  @override
  ConsumerState<_ChangeSheet> createState() => _ChangeSheetState();
}

class _ChangeSheetState extends ConsumerState<_ChangeSheet> {
  String _kind = 'equipment';
  final _text = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _text.text.trim();
    if (text.isEmpty || _busy) return;
    setState(() => _busy = true);
    try {
      await ref.read(servicesProvider).training.requestChange(kind: _kind, text: text);
      HapticFeedback.mediumImpact();
      ref.invalidate(todayChangeProvider);
      if (mounted) Navigator.pop(context);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      showToast(
        context,
        e.status == 429 ? 'Ya tienes 3 pedidos esperando. Espera a que ${widget.professional} los vea.' : e.message,
        error: true,
      );
    } catch (_) {
      if (!mounted) return;
      setState(() => _busy = false);
      showToast(context, 'No se pudo enviar. Intenta de nuevo.', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Padding(
      padding: EdgeInsets.fromLTRB(22, 0, 22, 16 + MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          child: Column(
            key: const Key('change-sheet'),
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('¿Qué cambiamos hoy?', style: RcFont.title(28, color: g.foreground)),
              const SizedBox(height: 4),
              Text(
                '${widget.professional} lo revisa antes de que cambie tu plan.',
                style: TextStyle(fontSize: 15, color: g.mutedForeground),
              ),
              const SizedBox(height: 18),
              for (final (value, label, icon) in _kinds) ...[
                Semantics(
                  button: true,
                  selected: _kind == value,
                  child: Pressable(
                    key: Key('change-$value'),
                    onTap: () => setState(() => _kind = value),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 160),
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                      decoration: BoxDecoration(
                        color: g.card,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: _kind == value ? g.foreground : g.border, width: _kind == value ? 2 : 1),
                      ),
                      child: Row(
                        children: [
                          Icon(icon, size: 21, color: g.foreground),
                          const SizedBox(width: 14),
                          Expanded(child: Text(label, style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w600))),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 8),
              ],
              const SizedBox(height: 8),
              Text('Cuéntale', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: g.foreground)),
              const SizedBox(height: 8),
              TextField(
                key: const Key('change-text'),
                controller: _text,
                minLines: 2,
                maxLines: 5,
                maxLength: 500,
                onChanged: (_) => setState(() {}),
                textCapitalization: TextCapitalization.sentences,
                style: const TextStyle(fontSize: 16, height: 1.4),
                decoration: InputDecoration(hintText: _hints[_kind], counterText: ''),
              ),
              const SizedBox(height: 14),
              BrandButton(
                key: const Key('change-send'),
                label: 'Enviar a ${widget.professional}',
                busy: _busy,
                onTap: _text.text.trim().isEmpty ? null : _send,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// La tarjeta del pedido de hoy: esperando a quien decide, o lo que decidió.
class ChangeRequestCard extends ConsumerStatefulWidget {
  const ChangeRequestCard({super.key, required this.request});
  final ChangeRequest request;

  @override
  ConsumerState<ChangeRequestCard> createState() => _ChangeRequestCardState();
}

class _ChangeRequestCardState extends ConsumerState<ChangeRequestCard> {
  bool _busy = false;

  Future<void> _cancel() async {
    setState(() => _busy = true);
    try {
      await ref.read(servicesProvider).training.cancelChange(widget.request.id);
      ref
        ..invalidate(todayChangeProvider)
        ..invalidate(planProvider);
    } catch (_) {
      if (mounted) showToast(context, 'No se pudo cancelar. Intenta de nuevo.', error: true);
    }
    if (mounted) setState(() => _busy = false);
  }

  static String _usually(int minutes) {
    if (minutes < 60) return 'suele responder en $minutes min';
    final h = (minutes / 60).round();
    return 'suele responder en $h h';
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final r = widget.request;
    final who = r.professionalFirst;
    if (r.open) {
      final at = r.createdAt == null ? null : DateFormat('H:mm').format(r.createdAt!.toLocal());
      final sub = [
        if (at != null) 'Pediste el cambio a las $at',
        if (r.typicalMinutes != null) _usually(r.typicalMinutes!),
      ].join(' · ');
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Surface(
            key: const Key('change-waiting'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      width: 48,
                      height: 48,
                      decoration: const BoxDecoration(color: StatusColors.warningSoft, shape: BoxShape.circle),
                      child: const Icon(Icons.schedule_rounded, color: StatusColors.warning),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Esperando a $who', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: g.foreground)),
                          if (sub.isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(sub, style: TextStyle(fontSize: 14, height: 1.35, color: g.mutedForeground)),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Text('«${r.text}»', style: TextStyle(fontSize: 16, height: 1.45, color: g.foreground)),
                const SizedBox(height: 12),
                Text(
                  r.kind == 'pain'
                      ? 'Mientras tanto, no hagas lo que te duele. Si el dolor es fuerte, consulta a un médico.'
                      : 'Mientras tanto, puedes calentar: 5 minutos de movilidad suave.',
                  style: TextStyle(fontSize: 14, height: 1.4, color: g.mutedForeground),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          OutlinedButton(
            key: const Key('change-cancel'),
            onPressed: _busy ? null : _cancel,
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(54),
              foregroundColor: g.foreground,
              backgroundColor: g.card,
              side: BorderSide(color: g.border),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
              textStyle: TextStyle(fontFamily: Theme.of(context).textTheme.bodyMedium?.fontFamily, fontSize: 16, fontWeight: FontWeight.w800),
            ),
            child: const Text('Cancelar el pedido'),
          ),
        ],
      );
    }
    final approved = r.status == 'approved';
    final title = switch (r.status) {
      'approved' => '$who aprobó tu cambio',
      'rejected' => 'Hoy sigue tu plan normal',
      'expired' => 'Hoy sigue tu plan normal',
      _ => 'Tu pedido',
    };
    final body = r.note ??
        (approved ? 'Tu entrenamiento de hoy ya tiene el cambio.' : r.status == 'expired' ? '$who no alcanzó a verlo hoy.' : null);
    return Surface(
      key: Key('change-${r.status}'),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: approved ? StatusColors.successSoft : g.secondary,
              shape: BoxShape.circle,
            ),
            child: Icon(
              approved ? Icons.check_rounded : Icons.info_outline_rounded,
              color: approved ? StatusColors.success : g.mutedForeground,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: g.foreground)),
                if (body != null) ...[
                  const SizedBox(height: 3),
                  Text(
                    r.note != null ? '«$body»' : body,
                    style: TextStyle(fontSize: 14.5, height: 1.4, color: g.mutedForeground),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
