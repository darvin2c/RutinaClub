import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../catalog/models.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../state/catalog.dart';
import '../../state/services.dart';
import '../catalog/request_screen.dart' show HireThread;
import '../common.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import 'home.dart' show proHomeProvider;
import 'pro_common.dart';

/// Las solicitudes del catálogo que esperan respuesta en el espacio activo.
class ProRequestsScreen extends ConsumerWidget {
  const ProRequestsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(incomingRequestsProvider);
    return Scaffold(
      backgroundColor: context.grays.canvas,
      appBar: const ProAppBar(title: 'Solicitudes', subtitle: 'Gente del catálogo que quiere entrenar contigo'),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(incomingRequestsProvider);
          await ref.read(incomingRequestsProvider.future).catchError((_) => <HireRequest>[]);
        },
        child: AsyncBody<List<HireRequest>>(
          value: list,
          onRetry: () => ref.invalidate(incomingRequestsProvider),
          loading: const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 3)),
          builder: (all) => ListView(
            key: const Key('pro-requests'),
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 32),
            children: [
              if (all.isEmpty)
                const Padding(
                  padding: EdgeInsets.only(top: 40),
                  child: Muted(
                    'No hay solicitudes por ahora. Llegan cuando alguien te encuentra en el catálogo.',
                    size: 16,
                    align: TextAlign.center,
                  ),
                ),
              for (final r in all) ...[HireRequestTile(request: r), const SizedBox(height: 10)],
            ],
          ),
        ),
      ),
    );
  }
}

/// Una solicitud en una lista: quién, qué buscó y cuándo; abre la solicitud.
class HireRequestTile extends StatelessWidget {
  const HireRequestTile({super.key, required this.request});
  final HireRequest request;

  @override
  Widget build(BuildContext context) {
    final r = request;
    final detail = [
      ...r.snapshot.facts.take(2),
      if (r.snapshot.risks.isNotEmpty) 'señal de riesgo',
      ?r.fromDistrict,
    ].join(' · ');
    return Material(
      color: context.grays.card,
      borderRadius: BorderRadius.circular(22),
      child: InkWell(
        key: Key('hire-${r.id}'),
        borderRadius: BorderRadius.circular(22),
        onTap: () => context.push('/pro/solicitud/${r.id}'),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
          child: Row(
            children: [
              PersonAvatar(name: r.fromName, size: 44),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(r.fromName, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                    Muted(detail, size: 14, maxLines: 2),
                    const SizedBox(height: 2),
                    Muted('Desde el catálogo · ${agoText(r.createdAt)}', size: 12.5),
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: context.grays.mutedForeground),
            ],
          ),
        ),
      ),
    );
  }
}

/// La solicitud de alguien del catálogo (prototipo `clientes.html`, Solicitud): su mensaje, lo que
/// la IA resume de su ficha y sus señales de riesgo, un hilo corto para preguntarle antes de
/// decidir, y Aceptar o Rechazar. Al aceptar, "Armar su rutina" abre el hilo con la IA.
class ProRequestScreen extends ConsumerStatefulWidget {
  const ProRequestScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<ProRequestScreen> createState() => _ProRequestScreenState();
}

class _ProRequestScreenState extends ConsumerState<ProRequestScreen> {
  HireRequest? _request;

  /// Aceptada aquí: el id del nuevo cliente y la hora.
  ({String clientId, DateTime at})? _accepted;
  var _busy = false;
  var _sending = false;
  final _scroll = ScrollController();

  ({String id, bool asPro}) get _key => (id: widget.id, asPro: true);

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _send(String text) async {
    setState(() => _sending = true);
    try {
      await ref.read(servicesProvider).catalog.sendRequestMessage(widget.id, text, asPro: true);
      ref.invalidate(hireMessagesProvider(_key));
      await ref.read(hireMessagesProvider(_key).future);
      _toEnd();
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  /// Lo recién escrito queda a la vista.
  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (_scroll.hasClients) {
      _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 300), curve: Curves.easeOutCubic);
    }
  });

  Future<void> _accept(HireRequest r) async {
    setState(() => _busy = true);
    try {
      final clientId = await ref.read(servicesProvider).catalog.accept(r.id);
      HapticFeedback.mediumImpact();
      ref
        ..invalidate(incomingRequestsProvider)
        ..invalidate(proHomeProvider);
      if (mounted) setState(() => _accepted = (clientId: clientId, at: DateTime.now()));
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reject(HireRequest r) async {
    final reason = await showGlassSheet<String>(context, builder: (_) => Padding(padding: sheetPadding, child: _RejectSheet(name: r.fromFirst)));
    if (reason == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref.read(servicesProvider).catalog.reject(r.id, reason: reason.isEmpty ? null : reason);
      ref
        ..invalidate(incomingRequestsProvider)
        ..invalidate(proHomeProvider);
      if (!mounted) return;
      showToast(context, 'Le avisamos a ${r.fromFirst}.');
      context.canPop() ? context.pop() : context.go('/pro');
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        showToast(context, ApiException.from(e).message, error: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final list = ref.watch(incomingRequestsProvider);
    // Aceptada, ya no viene en la lista de pendientes: se queda la que se mostraba.
    final r = list.value?.where((x) => x.id == widget.id).firstOrNull ?? _request;
    if (r != null) _request = r;
    final accepted = _accepted;
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: ProAppBar(
        title: r == null ? 'Solicitud' : (accepted == null ? 'Solicitud de ${r.fromName}' : r.fromName),
        subtitle: r == null
            ? null
            : accepted == null
            ? 'Desde el catálogo · ${agoText(r.createdAt)}'
            : 'Tu cliente desde hoy',
      ),
      body: r == null
          ? (list.isLoading
                ? const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 4))
                : list.hasError
                ? ErrorBox(error: list.error!, onRetry: () => ref.invalidate(incomingRequestsProvider))
                : const Center(child: Muted('Esta solicitud ya se respondió o venció.', size: 16)))
          : Column(
              children: [
                Expanded(child: _thread(context, r, accepted)),
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: g.card,
                    border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.6))),
                  ),
                  child: SafeArea(
                    top: false,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      child: accepted != null
                          ? BrandButton(
                              key: const Key('request-build-routine'),
                              label: 'Armar su rutina',
                              icon: Icons.auto_awesome_rounded,
                              onTap: () => context.pushReplacement('/pro/hilo', extra: 'Rutina para ${r.fromName}'),
                            )
                          : Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                ThreadComposer(
                                  hint: 'Escríbele antes de decidir…',
                                  enabled: !_sending,
                                  onSend: (t) => unawaited(_send(t)),
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    Expanded(
                                      child: BrandButton(
                                        key: const Key('request-reject'),
                                        label: 'Rechazar',
                                        secondary: true,
                                        onTap: _busy ? null : () => _reject(r),
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: BrandButton(
                                        key: const Key('request-accept'),
                                        label: 'Aceptar',
                                        busy: _busy,
                                        onTap: () => _accept(r),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                    ),
                  ),
                ),
              ],
            ),
    );
  }

  Widget _thread(BuildContext context, HireRequest r, ({String clientId, DateTime at})? accepted) {
    final s = r.snapshot;
    final messages = ref.watch(hireMessagesProvider(_key)).value ?? const <HireMessage>[];
    final intro = r.aiSummary ?? _fallbackIntro(r);
    return ListView(
      key: const Key('pro-hire-request'),
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
      children: [
        if (r.message.trim().isNotEmpty) ...[
          OtherBubble(name: r.fromName, text: r.message.trim(), time: '${r.fromFirst} · ${timeOf(r.createdAt)}'),
          const SizedBox(height: 18),
        ],
        if (accepted != null) ...[
          _AcceptedCard(name: r.fromFirst, at: accepted.at),
          const SizedBox(height: 18),
          AiMessage(
            text: s.risks.isEmpty
                ? 'Ya tienes su ficha${r.shareHistory ? ' y su historial' : ''}. Cuando quieras, pídeme aquí su rutina y te la dejo para aprobar.'
                : 'Su plan sigue con lo que carga ${_joint(s.risks.first)} en pausa hasta que tú lo revises. Cuando quieras, pídeme su rutina sin carga en esa zona y te la dejo para aprobar.',
            children: [
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _Chip(
                    key: const Key('request-write-first'),
                    label: 'Primero le escribo',
                    onTap: () => context.pushReplacement('/pro/mensajes/${accepted.clientId}'),
                  ),
                  _Chip(label: 'Volver al inicio', onTap: () => context.go('/pro')),
                ],
              ),
            ],
          ),
        ] else ...[
          AiMessage(
            text: intro,
            children: [
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final f in s.facts) _Fact(f),
                  if (r.shareHistory && s.sessions > 0)
                    _Fact('${s.sessions} sesiones${s.compliancePct == null ? '' : ' · ${s.compliancePct} %'}'),
                ],
              ),
              for (final risk in s.risks) _RiskNote(risk: risk),
              if (r.searchedFor != null || r.aiRecommended)
                Muted(
                  [
                    ?r.searchedFor,
                    if (r.aiRecommended) 'Su entrenador IA le recomendó un profesional',
                  ].join('. '),
                  size: 14,
                ),
              Muted(
                r.shareHistory
                    ? 'Si aceptas, trae su historial, tú apruebas sus planes desde ahí y su cupo pasa a tu cuenta.'
                    : 'Si aceptas, empieza contigo desde cero (no compartió su historial) y su cupo pasa a tu cuenta.',
                size: 14.5,
              ),
            ],
          ),
          if (messages.isNotEmpty) ...[
            const SizedBox(height: 18),
            HireThread(messages: messages, mine: (m) => m.mine ?? m.authorName != r.fromName),
          ],
        ],
      ],
    );
  }

  static String _fallbackIntro(HireRequest r) =>
      '${r.fromFirst} ${r.aiRecommended ? 'entrena por su cuenta y su entrenador IA le recomendó un profesional' : 'te encontró en el catálogo'}. Esto trae de su ficha:';

  static String _joint(RiskSignal s) => s.joint == null ? 'esa zona' : 'la ${jointLabels[s.joint] ?? s.joint}';
}

class _Fact extends StatelessWidget {
  const _Fact(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
      decoration: BoxDecoration(
        color: g.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: g.border),
      ),
      child: Text(text, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
    );
  }
}

class _RiskNote extends StatelessWidget {
  const _RiskNote({required this.risk});
  final RiskSignal risk;

  @override
  Widget build(BuildContext context) {
    // En oscuro, el ámbar sobre fondo oscuro (no la tarjeta crema, que encandila).
    final dark = context.brand.dark;
    return Container(
    padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
    decoration: BoxDecoration(
      color: dark ? const Color(0xff33290f) : context.brand.warningSoft,
      borderRadius: BorderRadius.circular(18),
      border: dark ? Border.all(color: context.brand.warning.withValues(alpha: 0.35)) : null,
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(Icons.warning_amber_rounded, size: 20, color: context.brand.warning),
        const SizedBox(width: 10),
        Expanded(
          child: Text.rich(
            TextSpan(
              children: [
                const TextSpan(text: 'Señal de riesgo: ', style: TextStyle(fontWeight: FontWeight.w800)),
                TextSpan(text: risk.detail),
              ],
            ),
            style: TextStyle(fontSize: 15, height: 1.4, color: dark ? const Color(0xffffe2a8) : const Color(0xff3d2a00)),
          ),
        ),
      ],
    ),
  );
  }
}

class _AcceptedCard extends StatelessWidget {
  const _AcceptedCard({required this.name, required this.at});
  final String name;
  final DateTime at;

  @override
  Widget build(BuildContext context) => Container(
    key: const Key('request-accepted'),
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
    decoration: BoxDecoration(
      color: context.brand.successSoft,
      borderRadius: BorderRadius.circular(22),
      border: Border.all(color: context.brand.success.withValues(alpha: 0.6)),
    ),
    child: Row(
      children: [
        Container(
          width: 46,
          height: 46,
          decoration: BoxDecoration(color: context.brand.success, shape: BoxShape.circle),
          child: const Icon(Icons.check_rounded, color: Colors.white),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Aceptaste a $name', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Color(0xff10301f))),
              Text('Le avisamos · ${timeOf(at)}', style: const TextStyle(fontSize: 14, color: Color(0xff2f5a43))),
            ],
          ),
        ),
      ],
    ),
  );
}

class _Chip extends StatelessWidget {
  const _Chip({super.key, required this.label, required this.onTap});
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Material(
      color: g.card,
      shape: StadiumBorder(side: BorderSide(color: g.border)),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
          child: Text(label, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700)),
        ),
      ),
    );
  }
}

/// Rechazar con un motivo opcional (le llega a quien pidió).
class _RejectSheet extends StatefulWidget {
  const _RejectSheet({required this.name});
  final String name;

  @override
  State<_RejectSheet> createState() => _RejectSheetState();
}

class _RejectSheetState extends State<_RejectSheet> {
  static const _reasons = ['No tengo cupo ahora', 'No trabajo con lo que necesita', 'No atiendo en su zona'];
  String? _picked;

  @override
  Widget build(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text('¿Por qué no puedes?', style: RcFont.title(24, color: context.grays.foreground)),
      const SizedBox(height: 4),
      Muted('${widget.name} lo verá. Es opcional.', size: 15),
      const SizedBox(height: 14),
      PillChoice<String>(
        options: _reasons,
        selected: _picked,
        label: (s) => s,
        onSelect: (s) => setState(() => _picked = _picked == s ? null : s),
      ),
      const SizedBox(height: 18),
      BrandButton(
        key: const Key('reject-confirm'),
        label: 'Rechazar solicitud',
        onTap: () => Navigator.of(context).pop(_picked ?? ''),
      ),
    ],
  );
}
