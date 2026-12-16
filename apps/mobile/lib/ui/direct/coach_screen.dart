import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../catalog/models.dart';
import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../pro/ai_thread.dart';
import '../../pro/models.dart' show DraftRow, Proposal;
import '../../state/data.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import '../pro/my_plan_screen.dart' show plansUrl;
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

/// Su cupo (§10, sin montos). Null si la API no lo dice: la app no inventa una pausa.
final coachSubscriptionProvider = FutureProvider.autoDispose<Subscription?>((ref) async {
  try {
    return await ref.watch(servicesProvider).coach.subscription();
  } catch (_) {
    return null;
  }
});

/// Lo que dice la app cuando su prueba terminó y la API no mandó su propio texto.
const lapsedText =
    'Tu prueba terminó. Tu plan sigue aquí y puedes seguir entrenándolo; para que vuelva a conversar contigo y a ajustarlo, sigue con tu entrenador IA.';

/// Pide a su entrenador IA que arme lo que falta de su plan (desde Hoy, Comer o al reintentar).
/// [open]: hay algo que ver en el chat (el plan armándose o la pausa por la prueba vencida).
/// [runId]: la corrida que arrancó, si arrancó.
Future<({bool open, String? runId})> requestCoachPlan(BuildContext context, WidgetRef ref) async {
  try {
    final r = await ref.read(servicesProvider).coach.generatePlan();
    return (open: true, runId: r.runId.isEmpty ? null : r.runId);
  } catch (err) {
    final e = ApiException.from(err);
    if (!context.mounted) return (open: false, runId: null);
    switch (e.reason) {
      case 'RUN_ACTIVE':
        return (open: true, runId: null); // Ya lo está armando: el chat muestra cómo va.
      case 'SUBSCRIPTION_LAPSED':
        ref.invalidate(coachSubscriptionProvider);
        return (open: true, runId: null);
      case 'NEEDS_CLEARANCE':
        final go = await showConfirmSheet(
          context,
          title: 'Antes, el visto bueno de un médico',
          message: e.message,
          confirm: 'Buscar un profesional',
          cancel: 'Entendido',
          icon: Icons.health_and_safety_rounded,
        );
        if (go && context.mounted) context.go('/profesionales');
        return (open: false, runId: null);
      case 'PLAN_EXISTS':
        ref.invalidate(planProvider);
        showToast(context, e.message);
        return (open: false, runId: null);
      default:
        showToast(context, e.message, error: true);
        return (open: false, runId: null);
    }
  }
}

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

  /// La corrida que arma su plan y los pasos que ya terminó (llegan en vivo).
  String? _planRun;
  final _planSteps = <AiStep>[];

  /// La última vez que armaba su plan se cortó: lo dice y deja reintentar.
  var _planFailed = false;
  var _retrying = false;

  /// Corridas que ya terminaron: un 202 que llega tarde no vuelve a abrir el progreso.
  final _doneRuns = <String>{};

  /// Su prueba terminó: se ve todo, pero no se conversa ni se ajusta (409 SUBSCRIPTION_LAPSED).
  String? _lapsed;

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
      final sub = ref.read(coachSubscriptionProvider.future);
      final list = await coach.messages();
      final paused = (await sub)?.status == 'lapsed';
      if (!mounted) return;
      _messages
        ..clear()
        ..addAll(list);
      // Las acciones de lo viejo ya no se ofrecen: solo las de la última respuesta.
      if (list.length > 1) _settled.addAll([for (final m in list.take(list.length - 1)) m.id]);
      // Un plan que terminó antes de abrir el chat: Hoy y Comer ya no deben ofrecer armarlo.
      if (list.any((m) => m.part<AssignedPart>() != null)) ref.invalidate(planProvider);
      if (paused) _pause(lapsedText);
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
        case AiReady(:final activeRunId):
          if (activeRunId != null) _activeRun = activeRunId;
          // Lo que terminó entre cargar los mensajes y conectarse (un plan de 3 s) no llega en vivo.
          unawaited(_catchUp());
        case AiRun(:final runId, :final running, :final failed, :final purpose):
          if (running) {
            _activeRun = runId;
            if (purpose == 'generate' && _planRun != runId) _startPlan(runId);
          } else {
            _doneRuns.add(runId);
            if (_activeRun == runId) _activeRun = null;
            if (_planRun == runId) {
              // Lo que alcanzó a quedar (la rutina, aunque falle la dieta) ya se ve en Hoy.
              _planRun = null;
              _planFailed = failed;
              if (!failed) _planSteps.clear();
              ref
                ..invalidate(planProvider)
                ..invalidate(coachStateProvider);
            } else if (failed) {
              showToast(context, 'Tu entrenador no pudo responder. Vuelve a intentarlo.', error: true);
            }
          }
        case AiStepEvent(:final runId, :final step):
          // Solo la corrida que arma el plan cuenta sus pasos (su `run` llega antes, también al reconectar).
          if (_planRun == runId) _planSteps.add(step);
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
          if (message.part<AssignedPart>() != null) ref.invalidate(planProvider);
          if (message.author == AiAuthor.ai && message.runId != null && message.runId == _planRun) {
            _planRun = null;
            _planSteps.clear();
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

  /// Suma los mensajes que llegaron a la base mientras el SSE no estaba conectado.
  Future<void> _catchUp() async {
    try {
      final list = await ref.read(servicesProvider).coach.messages();
      if (!mounted) return;
      final fresh = [for (final m in list) if (!_messages.any((x) => x.id == m.id)) m];
      if (fresh.isEmpty) return;
      setState(() {
        _settled.addAll(_messages.map((m) => m.id));
        _messages.addAll(fresh);
        if (fresh.any((m) => m.runId != null && m.runId == _planRun)) {
          _planRun = null;
          _planSteps.clear();
        }
      });
      if (fresh.any((m) => m.part<AssignedPart>() != null)) ref.invalidate(planProvider);
      _toEnd();
    } catch (_) {
      // Sin red: lo que falte llega al volver a abrir el chat.
    }
  }

  void _startPlan(String runId) {
    _planRun = runId;
    _planFailed = false;
    _retrying = false;
    _planSteps.clear();
  }

  /// La pausa por la prueba vencida: lo que había quedado por elegir ya no se ofrece.
  void _pause(String message) {
    _lapsed = message;
    _settled.addAll(_messages.map((m) => m.id));
  }

  /// Vuelve a pedir su plan: solo arma lo que falta. Si no arranca, [from] vuelve a ofrecer su botón.
  Future<void> _retryPlan({String? from}) async {
    setState(() => _retrying = true);
    final r = await requestCoachPlan(context, ref);
    final sub = r.open ? await ref.read(coachSubscriptionProvider.future) : null;
    if (!mounted) return;
    setState(() {
      _retrying = false;
      if (sub?.status == 'lapsed') {
        _planFailed = false;
        _pause(lapsedText);
      } else if (r.runId != null && _planRun != r.runId && !_doneRuns.contains(r.runId)) {
        _startPlan(r.runId!);
        _activeRun = r.runId;
      } else if (!r.open && from != null) {
        _settled.remove(from);
      }
    });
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
    } catch (err) {
      if (!mounted) return;
      final e = ApiException.from(err);
      if (e.reason == 'SUBSCRIPTION_LAPSED') {
        ref.invalidate(coachSubscriptionProvider);
        setState(() => _pause(e.message));
        return;
      }
      showToast(context, e.message, error: true);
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
      case 'retry_plan':
        // Arma solo lo que faltó (la dieta, la rutina o ambas).
        unawaited(_retryPlan(from: m.id));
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
                  child: _lapsed != null
                      ? CoachLapsedPanel(message: _lapsed!)
                      : riskActions != null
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
    final thinking =
        _activeRun != null && _planRun == null && !_texts.keys.any((id) => !_messages.any((m) => m.id == id));
    final streaming = _texts.entries.where((e) => !_messages.any((m) => m.id == e.key)).toList();
    return ListView(
      key: const Key('coach-chat'),
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
      children: [
        if (_messages.isEmpty && _lapsed == null && _planRun == null && !_planFailed)
          _Intro(onPick: (t) => unawaited(_send(t))),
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
        if (_planRun != null || _planFailed) ...[
          PlanProgressCard(
            steps: _planSteps,
            running: _planRun != null,
            failed: _planFailed,
            retrying: _retrying,
            onRetry: _lapsed == null ? () => unawaited(_retryPlan()) : null,
          ),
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
    final steps = m.part<StepsPart>();
    final ready = [for (final p in m.parts) if (p is AssignedPart) p];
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
          if (steps != null && steps.steps.isNotEmpty) ...[const SizedBox(height: 12), PlanSteps(steps: steps.steps)],
          if (ready.isNotEmpty) ...[const SizedBox(height: 12), PlanReadyCard(plans: ready)],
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

/// Mientras arma su plan: lo que ya hizo, con su check, y en qué va. Si se corta, lo dice y deja
/// reintentar (lo que alcanzó a quedar, como la rutina, ya está en su plan).
class PlanProgressCard extends StatelessWidget {
  const PlanProgressCard({
    super.key,
    required this.steps,
    required this.running,
    required this.failed,
    this.retrying = false,
    this.onRetry,
  });
  final List<AiStep> steps;
  final bool running;
  final bool failed;
  final bool retrying;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final done = steps.where((s) => !s.running).toList();
    final made = done.where((s) => !s.skipped).isNotEmpty;
    return Semantics(
      container: true,
      liveRegion: true,
      child: Container(
        key: Key(failed ? 'coach-plan-failed' : 'coach-plan-progress'),
        padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
        decoration: BoxDecoration(
          color: g.card,
          borderRadius: BorderRadius.circular(24),
          border: Border.all(color: g.border.withValues(alpha: 0.8)),
          boxShadow: b.lift,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Eyebrow(failed ? 'No terminé tu plan' : 'Armando tu plan', dot: !failed, color: failed ? b.danger : null),
            if (done.isNotEmpty) ...[const SizedBox(height: 10), PlanSteps(steps: done)],
            const SizedBox(height: 12),
            if (running)
              WorkingStatus(done.isEmpty ? 'Leyendo tu ficha para elegir tus ejercicios…' : 'Sigo con lo que falta…')
            else if (failed) ...[
              Text(
                !made
                    ? 'Se cortó mientras lo armaba. Tu ficha está intacta; vuelve a intentarlo.'
                    : 'Lo que quedó listo ya está en tu plan. Lo que falta lo vuelvo a intentar.',
                style: TextStyle(fontSize: 15.5, height: 1.4, color: g.foreground),
              ),
              if (onRetry != null) ...[
                const SizedBox(height: 14),
                BrandButton(
                  key: const Key('coach-plan-retry'),
                  label: 'Volver a intentar',
                  icon: Icons.refresh_rounded,
                  busy: retrying,
                  onTap: retrying ? null : onRetry,
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

/// Los pasos con su check: "Rutina de 3 días en casa · Unos 40 minutos por sesión".
class PlanSteps extends StatelessWidget {
  const PlanSteps({super.key, required this.steps});
  final List<AiStep> steps;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final s in steps)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 1),
                  child: s.skipped
                      ? Icon(Icons.remove_circle_outline_rounded, size: 20, color: g.mutedForeground)
                      : Icon(Icons.check_circle_rounded, size: 20, color: b.success),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        s.label,
                        style: TextStyle(
                          fontSize: 15.5,
                          height: 1.3,
                          fontWeight: FontWeight.w700,
                          color: s.skipped ? g.mutedForeground : g.foreground,
                        ),
                      ),
                      if (s.detail != null && s.detail!.trim().isNotEmpty)
                        Padding(padding: const EdgeInsets.only(top: 2), child: Muted(s.detail!, size: 14)),
                    ],
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// "Tu plan está listo": la rutina y la dieta que dejó vigentes, con a dónde ir a verlas.
class PlanReadyCard extends StatelessWidget {
  const PlanReadyCard({super.key, required this.plans});
  final List<AssignedPart> plans;

  /// Lo que quedó: si falta la dieta (o la rutina), el título no promete "tu plan".
  String get _title {
    final kinds = {for (final p in plans) p.kind};
    if (kinds.length == 1 && kinds.single == 'routine') return 'Tu rutina está lista';
    if (kinds.length == 1 && kinds.single == 'diet') return 'Tu dieta está lista';
    return 'Tu plan está listo';
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Container(
      key: const Key('coach-plan-ready'),
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
      decoration: BoxDecoration(
        color: b.successSoft,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: b.success.withValues(alpha: b.dark ? 0.6 : 0.7), width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(_title, style: RcFont.title(22, color: g.foreground)),
          const SizedBox(height: 4),
          Muted('Empieza hoy. En una semana reviso cómo te fue.', size: 14.5),
          for (final p in plans) ...[
            const SizedBox(height: 12),
            _PlanLink(
              key: Key('coach-plan-open-${p.kind ?? 'plan'}'),
              icon: p.kind == 'diet' ? Icons.restaurant_rounded : Icons.fitness_center_rounded,
              title: p.name ?? (p.kind == 'diet' ? 'Tu dieta' : 'Tu rutina'),
              action: p.kind == 'diet' ? 'Ver en Comer' : 'Ver en Entreno',
              onTap: () => context.go(p.kind == 'diet' ? '/comer' : '/entreno'),
            ),
          ],
        ],
      ),
    );
  }
}

class _PlanLink extends StatelessWidget {
  const _PlanLink({super.key, required this.icon, required this.title, required this.action, required this.onTap});
  final IconData icon;
  final String title;
  final String action;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Semantics(
      button: true,
      label: '$title. $action',
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        color: g.card,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
            child: Row(
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(13)),
                  child: Icon(icon, size: 21, color: b.softForeground),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: TextStyle(fontSize: 15.5, height: 1.25, fontWeight: FontWeight.w800, color: g.foreground)),
                      const SizedBox(height: 2),
                      Text(action, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: b.primary)),
                    ],
                  ),
                ),
                Icon(Icons.arrow_forward_rounded, size: 20, color: g.mutedForeground),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Su prueba terminó: el entrenador IA queda en pausa, sin montos. El plan sigue y se entrena.
class CoachLapsedPanel extends StatelessWidget {
  const CoachLapsedPanel({super.key, required this.message});
  final String message;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Semantics(
      container: true,
      liveRegion: true,
      child: Column(
        key: const Key('coach-lapsed'),
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(Icons.pause_circle_rounded, size: 22, color: b.primary),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Tu entrenador IA está en pausa',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: g.foreground),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(message, style: TextStyle(fontSize: 15, height: 1.4, color: g.mutedForeground)),
          const SizedBox(height: 14),
          BrandButton(
            key: const Key('coach-lapsed-cta'),
            label: 'Seguir con mi entrenador IA',
            icon: Icons.auto_awesome_rounded,
            onTap: () => unawaited(launchUrl(plansUrl, mode: LaunchMode.externalApplication)),
          ),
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
              // La cantidad a su ancho (hasta casi la mitad) y el nombre con el resto.
              child: LayoutBuilder(
                builder: (context, box) => Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Text(r.name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, height: 1.3)),
                    ),
                    const SizedBox(width: 12),
                    ConstrainedBox(
                      constraints: BoxConstraints(maxWidth: box.maxWidth * 0.45),
                      child: Text(
                        _amount(r),
                        textAlign: TextAlign.end,
                        style: const TextStyle(fontSize: 15.5, height: 1.3, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ],
                ),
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
        boxShadow: context.brand.softShadow,
      ),
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(Icons.warning_amber_rounded, size: 20, color: context.brand.danger),
              SizedBox(width: 8),
              Expanded(child: Eyebrow('Esto no lo ajusto por mi cuenta', color: context.brand.danger)),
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
    final paused = ref.watch(coachSubscriptionProvider).value?.status == 'lapsed';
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
                  if (!paused)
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
