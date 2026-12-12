import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../catalog/models.dart';
import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../pro/ai_thread.dart';
import '../../pro/models.dart' show DraftRow, Proposal;
import '../../state/data.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import '../pro/pro_common.dart';

/// Lo que el entrenador IA ajustó solo y lo que no quiso ajustar. Null: la API todavía no tiene
/// el entrenador (404), y la app no muestra nada de él.
final coachStateProvider = FutureProvider.autoDispose<CoachState?>((ref) async {
  try {
    return await ref.watch(servicesProvider).coach.state();
  } on ApiException catch (e) {
    if (e.status == 404) return null;
    rethrow;
  }
});

/// El chat con el entrenador IA del usuario directo (prototipo `directo.html`). Responde con hechos
/// de su plan, cambia "solo hoy" cuando se lo piden y, ante un dolor o una señal de riesgo, no
/// ajusta solo: pausa lo que carga esa zona y recomienda un profesional.
class CoachScreen extends ConsumerStatefulWidget {
  const CoachScreen({super.key, this.initial});

  /// Lo que viene escrito al abrir (p. ej. "¿Por qué subiste la sentadilla?").
  final String? initial;

  @override
  ConsumerState<CoachScreen> createState() => _CoachScreenState();
}

class _CoachScreenState extends ConsumerState<CoachScreen> {
  final _scroll = ScrollController();
  final _messages = <AiMsg>[];
  final _texts = <String, String>{};
  StreamSubscription<AiThreadEvent>? _sub;
  var _loading = true;
  var _unavailable = false;

  /// Su espacio personal está en pausa mientras entrena con un profesional (409 PAUSED).
  var _paused = false;
  Object? _error;
  String? _activeRun;

  /// Mensajes cuyas acciones ya se usaron (o se dejaron con "Seguir…").
  final _settled = <String>{};

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  @override
  void dispose() {
    unawaited(_sub?.cancel());
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final coach = ref.read(servicesProvider).coach;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await coach.messages();
      if (!mounted) return;
      _messages
        ..clear()
        ..addAll(list);
      // Las acciones de lo viejo ya no se ofrecen: solo las de la última respuesta.
      if (list.length > 1) _settled.addAll([for (final m in list.take(list.length - 1)) m.id]);
      unawaited(_sub?.cancel());
      _sub = coach.watch().listen(_onEvent, onError: (_) {});
      setState(() => _loading = false);
      _toEnd(jump: true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _unavailable = e.status == 404;
        _paused = e.status == 409 && [e.code, e.reason, e.details?['reason']].contains('PAUSED');
        _error = _unavailable || _paused ? null : e;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = e;
        });
      }
    }
  }

  void _onEvent(AiThreadEvent e) {
    if (!mounted) return;
    setState(() {
      switch (e) {
        case AiRun(:final runId, :final running, :final failed):
          if (running) {
            _activeRun = runId;
          } else if (_activeRun == runId) {
            _activeRun = null;
            if (failed) showToast(context, 'Tu entrenador no pudo responder. Vuelve a intentarlo.', error: true);
          }
        case AiTextEvent(:final messageId, :final delta):
          _texts[messageId] = (_texts[messageId] ?? '') + delta;
        case AiMessageEvent(:final message):
          _texts.remove(message.id);
          final i = _messages.indexWhere((m) => m.id == message.id);
          if (i < 0) {
            _messages.add(message);
          } else {
            _messages[i] = message;
          }
          if (message.author == AiAuthor.ai) {
            HapticFeedback.lightImpact();
            // Lo que dejó hecho se ve en Hoy y en el plan.
            if (message.part<TodayOverridePart>() != null || message.part<RiskPart>() != null) {
              ref
                ..invalidate(planProvider)
                ..invalidate(coachStateProvider);
            }
          }
        case AiClosed(:final message):
          showToast(context, message, error: true);
        default:
          break;
      }
    });
    _toEnd();
  }

  void _toEnd({bool jump = false}) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      final end = _scroll.position.maxScrollExtent;
      jump ? _scroll.jumpTo(end) : _scroll.animateTo(end, duration: const Duration(milliseconds: 320), curve: Curves.easeOutCubic);
    });
  }

  Future<void> _send(String text) async {
    // Lo que había quedado pendiente de elegir se da por respondido al escribir.
    _settled.addAll(_messages.map((m) => m.id));
    try {
      final r = await ref.read(servicesProvider).coach.send(text);
      if (!mounted) return;
      setState(() {
        if (!_messages.any((m) => m.id == r.message.id)) _messages.add(r.message);
        _activeRun = r.runId ?? _activeRun;
      });
      _toEnd();
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    }
  }

  void _act(AiMsg m, CoachAction a) {
    setState(() => _settled.add(m.id));
    switch (a.action) {
      case 'open_today':
        context.go('/hoy');
      case 'open_catalog':
        final q = {'joint': ?a.joint, 'goal': ?a.goal};
        context.go(Uri(path: '/profesionales', queryParameters: q.isEmpty ? null : q).toString());
      case 'send':
        unawaited(_send(a.request ?? a.label));
      default:
        break; // keep_going: sigue con lo que hay.
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final last = _messages.lastOrNull;
    // Ante un riesgo, sus dos salidas van abajo, grandes, en vez del campo.
    final riskActions = last != null && !_settled.contains(last.id) && last.part<RiskPart>() != null
        ? last.part<ActionsPart>()
        : null;
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: const ProAppBar(title: 'Tu entrenador', subtitle: 'IA · conoce tu plan y tu ficha'),
      body: Column(
        children: [
          Expanded(child: _body(context)),
          if (!_unavailable && !_paused && !_loading && _error == null)
            DecoratedBox(
              decoration: BoxDecoration(color: g.card, border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.6)))),
              child: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                  child: riskActions != null
                      ? Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            for (var i = 0; i < riskActions.items.length; i++) ...[
                              if (i > 0) const SizedBox(height: 10),
                              BrandButton(
                                key: Key('coach-action-${riskActions.items[i].action}'),
                                label: riskActions.items[i].label,
                                secondary: i > 0,
                                onTap: () => _act(last!, riskActions.items[i]),
                              ),
                            ],
                          ],
                        )
                      : ThreadComposer(
                          hint: 'Pregúntale a tu entrenador…',
                          initial: widget.initial,
                          enabled: _activeRun == null,
                          onSend: (t) => unawaited(_send(t)),
                          onMic: () async {
                            final said = await dictate(context, ref.read(servicesProvider).dictation);
                            if (said != null && said.trim().isNotEmpty) unawaited(_send(said.trim()));
                          },
                        ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _body(BuildContext context) {
    if (_loading) return const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 3));
    if (_paused) {
      return const Center(
        key: Key('coach-paused'),
        child: Padding(
          padding: EdgeInsets.all(28),
          child: Muted(
            'Mientras entrenas con tu profesional, tu entrenador IA está en pausa. Si dejas de entrenar con él, vuelve con todo lo tuyo.',
            size: 16,
            align: TextAlign.center,
          ),
        ),
      );
    }
    if (_unavailable) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(28),
          child: Muted('Tu entrenador IA llega muy pronto. Te avisamos apenas esté listo.', size: 16, align: TextAlign.center),
        ),
      );
    }
    if (_error != null) return ErrorBox(error: _error!, onRetry: _load);
    final thinking = _activeRun != null && !_texts.keys.any((id) => !_messages.any((m) => m.id == id));
    final streaming = _texts.entries.where((e) => !_messages.any((m) => m.id == e.key)).toList();
    return ListView(
      key: const Key('coach-chat'),
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
      children: [
        if (_messages.isEmpty) _Intro(onPick: (t) => unawaited(_send(t))),
        for (final m in _messages) ...[
          if (m.author == AiAuthor.person)
            MyBubble(m.body)
          else
            _CoachMessage(
              message: m,
              actionsOpen: !_settled.contains(m.id),
              onAction: (a) => _act(m, a),
            ),
          const SizedBox(height: 18),
        ],
        for (final s in streaming) ...[
          _Label(),
          const SizedBox(height: 6),
          StreamingText(s.value, streaming: true),
          const SizedBox(height: 18),
        ],
        if (thinking && streaming.isEmpty) ...[
          _Label(),
          const SizedBox(height: 10),
          Align(alignment: Alignment.centerLeft, child: PulseDots(color: context.brand.fill)),
        ],
      ],
    );
  }
}

class _Label extends StatelessWidget {
  @override
  Widget build(BuildContext context) => const Eyebrow('Entrenador IA', dot: true);
}

class _Intro extends StatelessWidget {
  const _Intro({required this.onPick});
  final ValueChanged<String> onPick;

  static const _ideas = ['Hoy solo tengo 20 minutos', 'Hoy no tengo mancuernas', '¿Qué como antes de entrenar?'];

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      _Label(),
      const SizedBox(height: 6),
      const Text(
        'Conozco tu plan y tu ficha. Si hoy tienes poco tiempo, te falta algo o algo te molesta, dímelo y lo ajusto.',
        style: TextStyle(fontSize: 16.5, height: 1.45),
      ),
      const SizedBox(height: 14),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [for (final i in _ideas) _ChipButton(label: i, onTap: () => onPick(i))],
      ),
    ],
  );
}

class _ChipButton extends StatelessWidget {
  const _ChipButton({super.key, required this.label, required this.onTap});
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

/// Lo que dice el entrenador: su texto y lo que dejó hecho (Hoy cambiado, lo pausado…).
class _CoachMessage extends StatelessWidget {
  const _CoachMessage({required this.message, required this.actionsOpen, required this.onAction});
  final AiMsg message;
  final bool actionsOpen;
  final ValueChanged<CoachAction> onAction;

  @override
  Widget build(BuildContext context) {
    final m = message;
    final override = m.part<TodayOverridePart>();
    final risk = m.part<RiskPart>();
    final actions = m.part<ActionsPart>();
    return Semantics(
      container: true,
      label: 'Tu entrenador dice',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Label(),
          if (m.body.trim().isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(m.body, style: const TextStyle(fontSize: 16.5, height: 1.45)),
          ],
          if (override != null) ...[const SizedBox(height: 12), TodayOverrideCard(part: override)],
          if (risk != null) ...[const SizedBox(height: 12), RiskCard(part: risk)],
          // Ante un riesgo las acciones van abajo, grandes (ver la pantalla).
          if (actions != null && actionsOpen && risk == null) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final a in actions.items)
                  _ChipButton(key: Key('coach-action-${a.action}'), label: a.label, onTap: () => onAction(a)),
              ],
            ),
          ],
          if (m.failed) ...[const SizedBox(height: 6), const Muted('No se pudo terminar esta respuesta.', size: 13)],
        ],
      ),
    );
  }
}

/// "Hoy · circuito · 20 min": el cambio de solo hoy que dejó listo.
class TodayOverrideCard extends StatelessWidget {
  const TodayOverrideCard({super.key, required this.part});
  final TodayOverridePart part;

  String _amount(DraftRow r) {
    final each = r.durationS != null ? '${r.durationS} s' : (r.repsMin != null ? '${r.repsMin}' : null);
    if (part.rounds != null && each != null) return '${part.rounds} vueltas × $each';
    return r.amount;
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      key: const Key('coach-today-override'),
      decoration: BoxDecoration(
        color: g.card,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: g.border.withValues(alpha: 0.8)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 16, 18, 6),
            child: Eyebrow(part.label, trailing: part.minutes == null ? null : '${part.minutes} min'),
          ),
          if (part.rows.isEmpty)
            const Padding(
              key: Key('coach-today-rest'),
              padding: EdgeInsets.fromLTRB(18, 4, 18, 10),
              child: Muted('Descanso: no hay sesión ese día.', size: 15),
            ),
          for (final r in part.rows)
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 8, 18, 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: Text(r.name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, height: 1.3))),
                  const SizedBox(width: 12),
                  Flexible(child: Text(_amount(r), textAlign: TextAlign.end, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800))),
                ],
              ),
            ),
          const SizedBox(height: 8),
          if (part.restBetweenRoundsS != null)
            Container(
              color: g.secondary,
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 12),
              child: Row(
                children: [
                  Icon(Icons.schedule_rounded, size: 19, color: g.mutedForeground),
                  const SizedBox(width: 10),
                  Expanded(child: Muted('${part.restBetweenRoundsS} s de descanso entre vueltas', size: 14.5)),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// "Esto no lo ajusto sola": la señal de riesgo, lo que pausó y cuándo ir a un médico.
class RiskCard extends StatelessWidget {
  const RiskCard({super.key, required this.part});
  final RiskPart part;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      key: const Key('coach-risk'),
      decoration: BoxDecoration(
        color: g.card,
        borderRadius: BorderRadius.circular(26),
        border: Border(top: BorderSide(color: context.brand.danger, width: 5)),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.06), blurRadius: 18, offset: const Offset(0, 6))],
      ),
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(Icons.warning_amber_rounded, size: 20, color: context.brand.danger),
              SizedBox(width: 8),
              Expanded(child: Eyebrow('Esto no lo ajusto sola', color: context.brand.danger)),
            ],
          ),
          const SizedBox(height: 10),
          Text(part.title, style: RcFont.title(25, color: g.foreground)),
          const SizedBox(height: 8),
          Text(part.body, style: const TextStyle(fontSize: 16, height: 1.45)),
          if (part.paused.isNotEmpty) ...[
            const SizedBox(height: 10),
            for (var i = 0; i < part.paused.length; i++) ...[
              if (i > 0) Divider(height: 1, color: g.border.withValues(alpha: 0.7)),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 11),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        part.paused[i].name,
                        style: TextStyle(
                          fontSize: 16,
                          color: g.mutedForeground,
                          decoration: TextDecoration.lineThrough,
                          decorationColor: g.mutedForeground,
                        ),
                      ),
                    ),
                    const Muted('en pausa', size: 14),
                  ],
                ),
              ),
            ],
          ],
          if (part.alarm != null) ...[const SizedBox(height: 10), Muted(part.alarm!, size: 14.5)],
        ],
      ),
    );
  }
}

/// La tarjeta de Hoy del usuario directo: "Ajusté tu plan esta semana", con su porqué y "Preguntar".
class CoachAdjustedCard extends ConsumerWidget {
  const CoachAdjustedCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(coachStateProvider).value;
    final Proposal? p = state?.adjustments.firstOrNull;
    if (p == null) return const SizedBox.shrink();
    final title = p.title.isNotEmpty ? p.title : p.after;
    final why = p.why ?? p.reason;
    final b = context.brand;
    return Padding(
      padding: const EdgeInsets.only(top: 18),
      child: Surface(
        key: const Key('coach-adjusted'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Eyebrow('Ajusté tu plan esta semana', dot: true),
            const SizedBox(height: 10),
            Text.rich(
              TextSpan(
                children: [
                  TextSpan(text: why.trim().isEmpty ? '$title. ' : '$title: ${_lower(why.trim())} '),
                  WidgetSpan(
                    alignment: PlaceholderAlignment.baseline,
                    baseline: TextBaseline.alphabetic,
                    child: GestureDetector(
                      key: const Key('coach-adjusted-ask'),
                      onTap: () => context.push(
                        Uri(path: '/entrenador', queryParameters: {'pregunta': 'Sobre «$title»: '}).toString(),
                      ),
                      child: Text(
                        'Preguntar',
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: b.primary),
                      ),
                    ),
                  ),
                ],
              ),
              style: const TextStyle(fontSize: 16, height: 1.45),
            ),
          ],
        ),
      ),
    );
  }

  static String _lower(String s) => s.isEmpty ? s : s[0].toLowerCase() + s.substring(1);
}
