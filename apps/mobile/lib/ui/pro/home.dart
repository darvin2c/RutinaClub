import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import '../../pro/models.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../hilo/hilo.dart';
import '../shell.dart' show TopBar;
import 'invite_sheet.dart';
import 'pro_common.dart';

final proHomeProvider = FutureProvider<ProHome>((ref) {
  ref.watch(activeOrgIdProvider);
  return ref.read(servicesProvider).pro.home();
});

/// Inicio del profesional: el pedido libre (escrito o dictado), lo que espera su visto bueno,
/// quién pidió entrenar con él y quién necesita atención.
class ProHomeScreen extends ConsumerWidget {
  const ProHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final home = ref.watch(proHomeProvider);
    final bottom = MediaQuery.paddingOf(context).bottom + 16;
    return BrandBackdrop(
      child: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          onRefresh: () => ref.refresh(proHomeProvider.future),
          child: ListView(
            key: const Key('pro-home'),
            padding: EdgeInsets.only(bottom: bottom),
            children: [
              const TopBar(),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
                child: switch (home) {
                  AsyncData(:final value) => _Body(home: value),
                  AsyncError() => Column(
                    children: [
                      const Notice(icon: Icons.cloud_off_rounded, text: 'No pudimos cargar tu inicio.'),
                      TextButton(onPressed: () => ref.invalidate(proHomeProvider), child: const Text('Reintentar')),
                    ],
                  ),
                  _ => const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body({required this.home});
  final ProHome home;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = ref.watch(meProvider)?.firstName ?? home.firstName;
    final p = home.proposals;
    final items = <Widget>[
      _Composer(name: name, ideas: home.ideas),
      if (p.isNotEmpty) ...[
        SectionLabel('Por aprobar', trailing: '1 de ${p.length}'),
        _Deck(key: ValueKey(p.first.id), proposal: p.first),
      ],
      if (home.requests.isNotEmpty) ...[
        const SectionLabel('Solicitud del catálogo'),
        for (final r in home.requests) _RequestCard(request: r),
      ],
      if (home.attention.isNotEmpty) ...[
        SectionLabel('Necesitan atención · ${home.attention.length}'),
        _AttentionList(items: home.attention),
      ],
      if (p.isEmpty && home.requests.isEmpty && home.attention.isEmpty) const _AllCaughtUp(),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [for (var i = 0; i < items.length; i++) Entrance(index: i < 6 ? i : 6, child: items[i])],
    );
  }
}

/// "¿Qué armamos hoy?": se escribe o se dicta lo que se quiere, y abre el hilo con la IA.
class _Composer extends ConsumerStatefulWidget {
  const _Composer({required this.name, required this.ideas});
  final String name;
  final List<Idea> ideas;

  @override
  ConsumerState<_Composer> createState() => _ComposerState();
}

class _ComposerState extends ConsumerState<_Composer> {
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _open(String request) {
    if (request.trim().isEmpty) return;
    FocusScope.of(context).unfocus();
    _text.clear();
    setState(() {});
    context.push('/pro/hilo', extra: request.trim());
  }

  Future<void> _dictate() async {
    final said = await dictate(context, ref.read(servicesProvider).dictation);
    if (said != null && mounted) _open(said);
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final typing = _text.text.trim().isNotEmpty;
    return Surface(
      padding: const EdgeInsets.fromLTRB(18, 22, 18, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: Text('¿Qué armamos hoy,\n${widget.name}?', style: RcFont.title(31, color: g.foreground, height: 1.08)),
          ),
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.fromLTRB(18, 6, 8, 8),
            decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(22)),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: TextField(
                    key: const Key('pro-request'),
                    controller: _text,
                    minLines: 2,
                    maxLines: 5,
                    textInputAction: TextInputAction.send,
                    onChanged: (_) => setState(() {}),
                    onSubmitted: _open,
                    style: const TextStyle(fontSize: 16.5, height: 1.4),
                    decoration: InputDecoration(
                      hintText: 'Rutina para Sofía, 3 días, empieza de cero…',
                      hintStyle: TextStyle(color: g.mutedForeground),
                      // Sin el borde ni el relleno del tema: el campo es la píldora gris.
                      border: InputBorder.none,
                      enabledBorder: InputBorder.none,
                      focusedBorder: InputBorder.none,
                      filled: false,
                      isCollapsed: true,
                      contentPadding: const EdgeInsets.only(top: 12, bottom: 12),
                    ),
                  ),
                ),
                Semantics(
                  button: true,
                  label: typing ? 'Pedir a la IA' : 'Dictar el pedido',
                  excludeSemantics: true,
                  child: Pressable(
                    onTap: typing ? () => _open(_text.text) : _dictate,
                    child: Container(
                      key: const Key('pro-request-action'),
                      width: 50,
                      height: 50,
                      decoration: BoxDecoration(color: typing ? b.fill : inkOf(context), shape: BoxShape.circle),
                      child: Icon(
                        typing ? Icons.arrow_upward_rounded : Icons.mic_none_rounded,
                        color: typing ? b.fillForeground : Colors.white,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          for (var i = 0; i < widget.ideas.length; i++) ...[
            if (i > 0) Divider(height: 1, color: g.border.withValues(alpha: 0.7)),
            _IdeaRow(idea: widget.ideas[i], onTap: () => _open(widget.ideas[i].request)),
          ],
        ],
      ),
    );
  }
}

class _IdeaRow extends StatelessWidget {
  const _IdeaRow({required this.idea, required this.onTap});
  final Idea idea;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final words = idea.text.split(' ');
    // El nombre va en negrita: hasta el primer verbo ("no", "necesita", "envió").
    final cut = words.indexWhere((w) => const ['no', 'necesita', 'envió', 'pidió'].contains(w));
    final who = cut <= 0 ? idea.text : words.take(cut).join(' ');
    final rest = cut <= 0 ? '' : ' ${words.skip(cut).join(' ')}';
    return InkWell(
      key: Key('idea-${idea.clientId}'),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(
          children: [
            PersonAvatar(name: who, size: 38),
            const SizedBox(width: 12),
            Expanded(
              child: Text.rich(
                TextSpan(
                  children: [
                    TextSpan(text: who, style: const TextStyle(fontWeight: FontWeight.w800)),
                    TextSpan(text: rest),
                  ],
                ),
                style: const TextStyle(fontSize: 15.5),
              ),
            ),
            const SizedBox(width: 8),
            Text(idea.action, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: b.primary)),
          ],
        ),
      ),
    );
  }
}

/// La propuesta de arriba del mazo: oscura, con lo de ahora tachado y lo propuesto. Aprobar la manda;
/// "Abrir" muestra el detalle y permite descartarla.
class _Deck extends ConsumerStatefulWidget {
  const _Deck({super.key, required this.proposal});
  final Proposal proposal;

  @override
  ConsumerState<_Deck> createState() => _DeckState();
}

class _DeckState extends ConsumerState<_Deck> {
  bool _busy = false;

  Future<void> _decide({required bool approve}) async {
    setState(() => _busy = true);
    final p = widget.proposal;
    final pro = ref.read(servicesProvider).pro;
    try {
      approve ? await pro.approve(p.id) : await pro.discard(p.id);
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      final first = p.clientName.split(' ').first;
      showToast(context, approve ? 'Aprobado: $first ya lo ve.' : 'Descartado: $first no lo verá.');
      ref.invalidate(proHomeProvider);
    } catch (_) {
      if (mounted) showToast(context, 'No se pudo. Intenta de nuevo.', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _open() async {
    final approve = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      backgroundColor: context.grays.card,
      builder: (_) => _ProposalSheet(proposal: widget.proposal),
    );
    if (approve != null) await _decide(approve: approve);
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final p = widget.proposal;
    const white = Colors.white;
    final soft = Colors.white.withValues(alpha: 0.62);
    return Container(
      key: const Key('deck'),
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 18),
      decoration: BoxDecoration(color: inkOf(context), borderRadius: BorderRadius.circular(30)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Eyebrow('${p.kind} · ${p.age}', dot: true, color: soft),
          const SizedBox(height: 14),
          Row(
            children: [
              PersonAvatar(name: p.clientName, size: 40),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(p.clientName, style: const TextStyle(color: white, fontSize: 16, fontWeight: FontWeight.w800)),
                    Text(p.plan, style: TextStyle(color: soft, fontSize: 14.5)),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Text(p.reason, style: RcFont.title(21, color: white, height: 1.22)),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: white.withValues(alpha: 0.07), borderRadius: BorderRadius.circular(18)),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Eyebrow('Ahora', color: soft),
                      const SizedBox(height: 4),
                      Text(
                        p.before,
                        style: TextStyle(
                          color: soft,
                          fontSize: 14.5,
                          decoration: TextDecoration.lineThrough,
                          decorationColor: soft,
                        ),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(6, 18, 10, 0),
                  child: Icon(Icons.chevron_right_rounded, color: soft, size: 20),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Eyebrow('Propuesta', color: soft),
                      const SizedBox(height: 4),
                      Text(p.after, style: const TextStyle(color: white, fontSize: 15, fontWeight: FontWeight.w800)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  key: const Key('deck-open'),
                  onPressed: _busy ? null : _open,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: white,
                    minimumSize: const Size.fromHeight(52),
                    side: BorderSide(color: white.withValues(alpha: 0.35)),
                    shape: const StadiumBorder(),
                    textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  child: const Text('Abrir'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton(
                  key: const Key('deck-approve'),
                  onPressed: _busy ? null : () => _decide(approve: true),
                  style: FilledButton.styleFrom(
                    backgroundColor: b.fill,
                    foregroundColor: b.fillForeground,
                    minimumSize: const Size.fromHeight(52),
                    shape: const StadiumBorder(),
                    textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  child: const Text('Aprobar'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ProposalSheet extends StatelessWidget {
  const _ProposalSheet({required this.proposal});
  final Proposal proposal;

  @override
  Widget build(BuildContext context) {
    final p = proposal;
    final first = p.clientName.split(' ').first;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Eyebrow('${p.kind} · ${p.clientName}', dot: true),
            const SizedBox(height: 10),
            Text(p.reason, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, height: 1.3)),
            const SizedBox(height: 16),
            DraftRowTile(
              row: DraftRow(id: 'p', name: p.after, amount: ''),
              before: DraftRow(id: 'p', name: p.before, amount: ''),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Icon(Icons.visibility_off_outlined, size: 17, color: context.grays.mutedForeground),
                const SizedBox(width: 7),
                Muted('$first aún no lo ve', size: 14),
              ],
            ),
            const SizedBox(height: 18),
            BrandButton(key: const Key('sheet-approve'), label: 'Aprobar', onTap: () => Navigator.pop(context, true)),
            const SizedBox(height: 8),
            BrandButton(
              key: const Key('sheet-discard'),
              label: 'Descartar',
              secondary: true,
              onTap: () => Navigator.pop(context, false),
            ),
          ],
        ),
      ),
    );
  }
}

class _RequestCard extends ConsumerWidget {
  const _RequestCard({required this.request});
  final JoinRequest request;

  Future<void> _answer(BuildContext context, WidgetRef ref, bool accept) async {
    await ref.read(servicesProvider).pro.answerRequest(request.id, accept: accept);
    if (!context.mounted) return;
    final first = request.name.split(' ').first;
    showToast(context, accept ? '$first ya es tu cliente.' : 'Le avisamos a $first.');
    ref.invalidate(proHomeProvider);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Surface(
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            PersonAvatar(name: request.name, size: 42),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(request.name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                  Muted(request.summary, size: 14),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: BrandButton(
                key: Key('request-decline-${request.id}'),
                label: 'Ahora no',
                secondary: true,
                height: 48,
                onTap: () => _answer(context, ref, false),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: BrandButton(
                key: Key('request-accept-${request.id}'),
                label: 'Aceptar',
                height: 48,
                onTap: () => _answer(context, ref, true),
              ),
            ),
          ],
        ),
      ],
    ),
  );
}

class _AttentionList extends StatelessWidget {
  const _AttentionList({required this.items});
  final List<Attention> items;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Surface(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) Divider(height: 1, indent: 66, color: g.border.withValues(alpha: 0.7)),
            InkWell(
              key: Key('attention-${items[i].clientId}'),
              onTap: () => context.push('/pro/mensajes/${items[i].clientId}'),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 16, 12),
                child: Row(
                  children: [
                    PersonAvatar(name: items[i].name, size: 38),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(items[i].name, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                          Muted(items[i].reason, size: 14),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Text(
                      items[i].since,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: items[i].urgent ? StatusColors.danger : g.mutedForeground,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Nada por aprobar ni nadie que necesite atención: se dice, y lo siguiente que suma es invitar.
class _AllCaughtUp extends StatelessWidget {
  const _AllCaughtUp();

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Padding(
      padding: const EdgeInsets.only(top: 22),
      child: Surface(
        key: const Key('all-caught-up'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(color: StatusColors.successSoft, borderRadius: BorderRadius.circular(14)),
                  child: const Icon(Icons.check_rounded, color: StatusColors.success),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text('Todo al día', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: g.foreground)),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              'Tus clientes tienen su plan y nadie lleva una semana sin entrenar. Si alguien necesita algo, aparece aquí.',
              style: TextStyle(fontSize: 15, height: 1.4, color: g.mutedForeground),
            ),
            const SizedBox(height: 14),
            OutlinedButton.icon(
              key: const Key('caught-up-invite'),
              onPressed: () => showInviteClient(context),
              icon: const Icon(Icons.person_add_alt_1_rounded),
              label: const Text('Invitar a un cliente', style: TextStyle(fontWeight: FontWeight.w800)),
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: g.foreground),
            ),
          ],
        ),
      ),
    );
  }
}
