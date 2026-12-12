import 'package:clock/clock.dart' as clk;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/tracking.dart';
import '../../models/org.dart';
import '../../pro/insights.dart';
import '../../pro/models.dart';
import '../../state/catalog.dart' show billingSummaryProvider;
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart' show showConfirmSheet;
import '../fx/kit.dart';
import '../fx/trend_chart.dart';
import '../hilo/hilo.dart';
import '../progress/photo_viewer.dart';
import 'home.dart' show proHomeProvider;
import 'lists.dart' show proClientsProvider;
import 'pro_common.dart';
import 'client_ficha.dart';
import 'thread_screen.dart' show openPlanEditor;

final progressSummaryProvider = FutureProvider.autoDispose.family<ProgressSummary, String>(
  (ref, id) => ref.watch(servicesProvider).insights.progressSummary(id),
);
final staffCheckinsProvider = FutureProvider.autoDispose.family<List<StaffCheckin>, String>(
  (ref, id) => ref.watch(servicesProvider).insights.checkins(id),
);
final clientSheetProvider = FutureProvider.autoDispose.family<ClientSheet, String>(
  (ref, id) => ref.watch(servicesProvider).insights.client(id),
);
final staffProgressProvider = FutureProvider.autoDispose.family<Progress, String>(
  (ref, id) => ref.watch(servicesProvider).insights.progress(id),
);

/// El avance de un cliente para el equipo (prototipo `clientes.html`, Progreso): el resumen de la
/// IA de 4 semanas, las cifras, la curva de peso, cómo van sus ejercicios y cada check-in con lo
/// que la IA vio en él.
class ClientProgressScreen extends ConsumerWidget {
  const ClientProgressScreen({super.key, required this.clientId, this.name = ''});
  final String clientId;
  final String name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = context.grays;
    final summary = ref.watch(progressSummaryProvider(clientId));
    final checkins = ref.watch(staffCheckinsProvider(clientId));
    final progress = ref.watch(staffProgressProvider(clientId));
    final sheet = ref.watch(clientSheetProvider(clientId)).value;
    final name = this.name.isNotEmpty ? this.name : sheet?.name ?? '';
    return Scaffold(
      backgroundColor: g.canvas,
      body: RefreshIndicator(
        onRefresh: () async {
          ref
            ..invalidate(progressSummaryProvider(clientId))
            ..invalidate(staffCheckinsProvider(clientId))
            ..invalidate(staffProgressProvider(clientId))
            ..invalidate(clientSheetProvider(clientId))
            ..invalidate(clientFichaProvider(clientId));
          await ref.read(progressSummaryProvider(clientId).future).catchError((_) => const ProgressSummary(text: ''));
        },
        child: ListView(
          key: const Key('client-progress'),
          padding: EdgeInsets.fromLTRB(20, MediaQuery.paddingOf(context).top + 8, 20, 40),
          children: [
            Row(
              children: [
                IconButton(
                  key: const Key('pro-back'),
                  tooltip: 'Atrás',
                  icon: const Icon(Icons.arrow_back_rounded),
                  onPressed: () => context.canPop() ? context.pop() : context.go('/pro/clientes'),
                ),
                const Spacer(),
                IconButton(
                  key: const Key('client-chat'),
                  tooltip: 'Escribirle',
                  icon: const Icon(Icons.chat_bubble_outline_rounded),
                  onPressed: () => context.push('/pro/mensajes/$clientId'),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                PersonAvatar(name: name, size: 64),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name, style: RcFont.title(28, color: g.foreground)),
                      const SizedBox(height: 4),
                      if (sheet?.paused == true)
                        const _PausedPill()
                      else if (sheet?.state case final st?)
                        _StatePill(state: st)
                      else
                        const Muted('Cliente', size: 15),
                    ],
                  ),
                ),
              ],
            ),
            if (sheet?.paused == true) ...[
              const SizedBox(height: 12),
              const Muted('Ve su historial, pero no registra entrenos ni comidas.', size: 15),
            ] else if (sheet?.stateDetail case final d? when d.isNotEmpty) ...[
              const SizedBox(height: 12),
              Muted(d, size: 15),
            ],
            const SizedBox(height: 18),
            if (sheet != null)
              _PlanCard(clientId: clientId, sheet: sheet, proposalId: summary.value?.pendingProposalId)
            else
              const SkeletonRows(rows: 2),
            const SizedBox(height: 14),
            ClientFichaCard(clientId: clientId, name: name),
            const SectionLabel('Progreso'),
            AsyncBody<ProgressSummary>(
              value: summary,
              onRetry: () => ref.invalidate(progressSummaryProvider(clientId)),
              loading: const SkeletonRows(rows: 3),
              builder: (s) => _Summary(summary: s),
            ),
            const SizedBox(height: 14),
            if (progress.value case final p? when p.weight.length >= 2) _WeightCard(progress: p),
            if (summary.value case final s? when s.lifts.isNotEmpty) ...[
              const SizedBox(height: 14),
              _Lifts(lifts: s.lifts),
            ],
            const SectionLabel('Check-ins'),
            AsyncBody<List<StaffCheckin>>(
              value: checkins,
              onRetry: () => ref.invalidate(staffCheckinsProvider(clientId)),
              loading: const SkeletonRows(rows: 2),
              builder: (list) => list.isEmpty
                  ? const Muted('Todavía no manda check-ins.', size: 15)
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (final c in list) ...[_CheckinTile(clientId: clientId, item: c), const SizedBox(height: 10)],
                      ],
                    ),
            ),
            // Pausar o reactivar: solo el dueño o un admin (la API lo exige igual).
            if (sheet != null && _isManager(ref)) _Access(clientId: clientId, name: name, paused: sheet.paused),
          ],
        ),
      ),
    );
  }
}

/// El resumen de la IA con su regla naranja y las tres cifras debajo.
class _Summary extends StatelessWidget {
  const _Summary({required this.summary});
  final ProgressSummary summary;

  @override
  Widget build(BuildContext context) {
    final s = summary;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Surface(
          key: const Key('progress-summary'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Eyebrow('Resumen de ${s.weeks} semanas', dot: true),
              const SizedBox(height: 12),
              AiRule(child: Text(s.text, style: const TextStyle(fontSize: 16.5, height: 1.45))),
              if (!s.byLuna) ...[const SizedBox(height: 8), const Muted('Resumen automático con sus cifras.', size: 12.5)],
            ],
          ),
        ),
        const SizedBox(height: 12),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: _Fact(
                label: 'Cumplimiento',
                value: s.compliancePct == null ? '—' : '${s.compliancePct} %',
                delta: s.complianceDelta == null || s.complianceDelta == 0
                    ? null
                    : '${s.complianceDelta! > 0 ? '+' : '−'}${s.complianceDelta!.abs()} pts',
                good: (s.complianceDelta ?? 0) >= 0,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Fact(
                label: 'Peso',
                value: s.weightKg == null ? '—' : decimal(s.weightKg),
                delta: _delta(s.weightDeltaKg, 'kg'),
                // Bajar o subir de peso no es bueno ni malo en sí: sin color de juicio.
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Fact(
                label: 'Cintura',
                value: s.waistCm == null ? '—' : '${decimal(s.waistCm)} cm',
                delta: _delta(s.waistDeltaCm, 'cm'),
              ),
            ),
          ],
        ),
      ],
    );
  }

  static String? _delta(double? v, String unit) {
    if (v == null || v == 0) return null;
    return '${v > 0 ? '+' : '−'}${decimal(v.abs())} $unit';
  }
}

/// La regla naranja a la izquierda: lo que escribió la IA.
class AiRule extends StatelessWidget {
  const AiRule({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => IntrinsicHeight(
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(width: 4, decoration: BoxDecoration(color: context.brand.fill, borderRadius: BorderRadius.circular(2))),
        const SizedBox(width: 14),
        Expanded(child: child),
      ],
    ),
  );
}

class _Fact extends StatelessWidget {
  const _Fact({required this.label, required this.value, this.delta, this.good});
  final String label;
  final String value;
  final String? delta;

  /// null: sin color de juicio.
  final bool? good;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final tone = switch (good) {
      true => context.brand.success,
      false => context.brand.danger,
      null => g.mutedForeground,
    };
    return Surface(
      radius: 22,
      padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Muted(label, size: 13.5, maxLines: 1),
          const SizedBox(height: 4),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(value, style: RcFont.title(26, color: g.foreground)),
          ),
          const SizedBox(height: 2),
          Text(delta ?? ' ', maxLines: 1, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: tone)),
        ],
      ),
    );
  }
}

class _WeightCard extends StatelessWidget {
  const _WeightCard({required this.progress});
  final Progress progress;

  @override
  Widget build(BuildContext context) {
    final w = progress.weight;
    return Surface(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Expanded(child: Text('Peso', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800))),
              Flexible(flex: 2, child: Muted('kg · ${w.length} check-ins', size: 13.5, align: TextAlign.end)),
            ],
          ),
          const SizedBox(height: 10),
          TrendChart(
            height: 150,
            points: [for (final p in w) (label: shortDate(p.date), value: p.kg)],
            semanticLabel: 'Peso de ${decimal(w.first.kg)} a ${decimal(w.last.kg)} kg',
          ),
        ],
      ),
    );
  }
}

class _Lifts extends StatelessWidget {
  const _Lifts({required this.lifts});
  final List<LiftTrend> lifts;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Surface(
      padding: EdgeInsets.zero,
      child: Column(
        children: [
          for (var i = 0; i < lifts.length; i++) ...[
            if (i > 0) Divider(height: 1, color: g.border.withValues(alpha: 0.7)),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 14, 14, 14),
              child: Row(
                children: [
                  Icon(Icons.fitness_center_rounded, size: 20, color: g.mutedForeground),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(lifts[i].name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, height: 1.25)),
                        const SizedBox(height: 2),
                        Muted(lifts[i].detail, size: 14),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  _TrendBadge(trend: lifts[i].trend),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TrendBadge extends StatelessWidget {
  const _TrendBadge({required this.trend});
  final String trend;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final (label, fg, bg) = switch (trend) {
      'up' => ('Sube', context.brand.success, context.brand.successSoft),
      'down' => ('Se cae', context.brand.danger, context.brand.dangerSoft),
      _ => ('Igual', g.mutedForeground, g.secondary),
    };
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 5, 12, 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: 7, height: 7, decoration: BoxDecoration(color: fg, shape: BoxShape.circle)),
          const SizedBox(width: 6),
          Text(label, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: fg)),
        ],
      ),
    );
  }
}

/// Un check-in: fecha, cifras y lo que la IA vio en él (dolor, peso que baja rápido, fotos).
class _CheckinTile extends ConsumerWidget {
  const _CheckinTile({required this.clientId, required this.item});
  final String clientId;
  final StaffCheckin item;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = item.checkin;
    final s = item.summary;
    final g = context.grays;
    // Todas las medidas que mandó, con su nombre (las claves de la API: waistCm, hipCm…).
    final facts = [
      if (c.weightKg != null) '${decimal(c.weightKg)} kg',
      if (c.bodyFatPct != null) '${decimal(c.bodyFatPct)} % grasa',
      for (final e in measurementNames.entries)
        if (c.measurements[e.key] case final v?) '${e.value.toLowerCase()} ${decimal(v)} cm',
    ];
    final note = c.note?.trim() ?? '';
    final review = c.review;
    return Surface(
      key: Key('checkin-${c.id}'),
      radius: 22,
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(friendlyDate(c.date), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
              if (item.reviewed)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.check_circle_rounded, size: 16, color: context.brand.success),
                    const SizedBox(width: 4),
                    Muted('Revisado', size: 13),
                  ],
                ),
            ],
          ),
          if (facts.isNotEmpty) ...[const SizedBox(height: 2), Muted(facts.join(' · '), size: 14)],
          if (s != null) ...[
            const SizedBox(height: 12),
            AiRule(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(s.text, style: const TextStyle(fontSize: 15, height: 1.4)),
                  if (s.pain || s.weightFast) ...[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        if (s.pain) const _Flag('Dolor'),
                        if (s.weightFast) const _Flag('Baja rápido de peso'),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ],
          // Lo que escribió, con sus palabras (aunque la IA lo resuma).
          if (note.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text('«$note»', style: const TextStyle(fontSize: 15, height: 1.4, fontStyle: FontStyle.italic)),
          ],
          if (c.photoUrls.isNotEmpty) ...[
            const SizedBox(height: 12),
            _CheckinPhotos(checkin: c),
          ],
          const SizedBox(height: 12),
          if (review != null)
            Container(
              key: Key('checkin-review-${c.id}'),
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
              decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(14)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Muted(review.byName.isEmpty ? 'Tu comentario' : 'Comentario de ${review.byName.split(' ').first}', size: 13),
                  const SizedBox(height: 2),
                  Text(review.comment, style: const TextStyle(fontSize: 15, height: 1.35)),
                ],
              ),
            )
          else
            BrandButton(
              key: Key('checkin-review-open-${c.id}'),
              label: 'Revisar y comentar',
              icon: Icons.rate_review_outlined,
              height: 48,
              secondary: true,
              onTap: () => reviewCheckin(context, ref, clientId: clientId, item: item),
            ),
        ],
      ),
    );
  }
}

class _CheckinPhotos extends StatelessWidget {
  const _CheckinPhotos({required this.checkin});
  final Checkin checkin;

  @override
  Widget build(BuildContext context) {
    final photos = [for (final u in checkin.photoUrls) ProgressPhoto(date: checkin.date, url: u, checkinId: checkin.id)];
    return SizedBox(
      height: 76,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: photos.length,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (_, i) => Semantics(
          button: true,
          label: 'Foto ${i + 1} de ${photos.length}',
          onTap: () => openPhotoViewer(context, photos, i),
          excludeSemantics: true,
          child: GestureDetector(
            key: Key('checkin-photo-${checkin.id}-$i'),
            onTap: () => openPhotoViewer(context, photos, i),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: SizedBox(width: 76, height: 76, child: ApiImage(photos[i].url)),
            ),
          ),
        ),
      ),
    );
  }
}

/// Revisar un check-in: un comentario (obligatorio en la API; le llega al cliente con un aviso). Una vez por
/// check-in: revisado, la ficha muestra el comentario y no ofrece mandar otro.
Future<void> reviewCheckin(BuildContext context, WidgetRef ref, {required String clientId, required StaffCheckin item}) async {
  final first = ref.read(clientSheetProvider(clientId)).value?.name.split(' ').first ?? '';
  final comment = await showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    backgroundColor: context.grays.card,
    builder: (_) => _ReviewSheet(item: item, first: first),
  );
  if (comment == null || !context.mounted) return;
  try {
    await ref.read(servicesProvider).insights.review(item.checkin.id, comment);
    HapticFeedback.lightImpact();
    ref
      ..invalidate(staffCheckinsProvider(clientId))
      ..invalidate(clientSheetProvider(clientId))
      ..invalidate(proClientsProvider)
      ..invalidate(proHomeProvider);
    if (context.mounted) showToast(context, first.isEmpty ? 'Revisado: le llega tu comentario.' : 'Revisado: a $first le llega tu comentario.');
  } on ApiException catch (e) {
    if (context.mounted) showToast(context, e.message, error: true);
  }
}

class _ReviewSheet extends StatefulWidget {
  const _ReviewSheet({required this.item, required this.first});
  final StaffCheckin item;
  final String first;

  @override
  State<_ReviewSheet> createState() => _ReviewSheetState();
}

class _ReviewSheetState extends State<_ReviewSheet> {
  final _text = TextEditingController();

  /// Para empezar rápido; se pueden editar.
  static const _quick = ['¡Vas muy bien! Sigue así.', 'Buen avance, ajustemos lo que falta.', 'Hablemos de la molestia antes del próximo entreno.'];

  @override
  void initState() {
    super.initState();
    _text.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ok = _text.text.trim().isNotEmpty;
    return Padding(
      padding: EdgeInsets.fromLTRB(22, 0, 22, 16 + MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        child: Column(
          key: const Key('review-sheet'),
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Check-in del ${friendlyDate(widget.item.checkin.date)}', style: RcFont.title(22, color: context.grays.foreground)),
            const SizedBox(height: 4),
            Muted(
              widget.first.isEmpty ? 'Tu comentario le llega con un aviso.' : 'Tu comentario le llega a ${widget.first} con un aviso.',
              size: 15,
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                // Píldoras propias: con letra grande el texto baja de línea (un chip no lo hace).
                for (final q in _quick)
                  Material(
                    color: context.brand.soft,
                    borderRadius: BorderRadius.circular(16),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(16),
                      onTap: () => _text
                        ..text = q
                        ..selection = TextSelection.collapsed(offset: q.length),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                        child: Text(
                          q,
                          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: context.brand.softForeground),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              key: const Key('review-input'),
              controller: _text,
              minLines: 2,
              maxLines: 5,
              maxLength: 2000,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(hintText: 'Escribe tu comentario', counterText: ''),
            ),
            const SizedBox(height: 14),
            BrandButton(
              key: const Key('review-send'),
              label: 'Marcar revisado y enviar',
              icon: Icons.send_rounded,
              onTap: ok ? () => Navigator.of(context).pop(_text.text.trim()) : null,
            ),
          ],
        ),
      ),
    );
  }
}

bool _isManager(WidgetRef ref) {
  final role = ref.watch(activeMembershipProvider)?.role;
  return role == Role.owner || role == Role.admin;
}

/// Pausar a un cliente (o reactivarlo): deja de registrar, su plan y su historial se guardan. Se pregunta antes,
/// con lo que pasa con el cobro en palabras (sin montos, D3).
class _Access extends ConsumerStatefulWidget {
  const _Access({required this.clientId, required this.name, required this.paused});
  final String clientId;
  final String name;
  final bool paused;

  @override
  ConsumerState<_Access> createState() => _AccessState();
}

class _AccessState extends ConsumerState<_Access> {
  bool _busy = false;

  String get _first => widget.name.split(' ').first;

  Future<void> _toggle() async {
    final pause = !widget.paused;
    final now = clk.clock.now();
    final next = DateTime(now.year, now.month + 1);
    final month = DateFormat('MMMM', 'es_PE').format(next);
    final ok = await showConfirmSheet(
      context,
      title: pause ? '¿Pausar a $_first?' : '¿Reactivar a $_first?',
      message: pause
          ? 'Ya no podrá registrar entrenos ni comidas aquí. Su plan, su historial y sus mensajes se guardan, y se reactiva '
                'cuando vuelva. Si la pausa es antes del 1 de $month, no se cobra en $month.'
          : 'Vuelve a entrenar con su plan de siempre. Se cobra este mes cuando vuelva a usar la app.',
      confirm: pause ? 'Pausar' : 'Reactivar',
      cancel: 'Cancelar',
      icon: pause ? Icons.pause_circle_outline_rounded : Icons.play_circle_outline_rounded,
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref
          .read(servicesProvider)
          .api
          .patch('/api/clients/${Uri.encodeComponent(widget.clientId)}', body: {'status': pause ? 'inactive' : 'active'});
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      ref
        ..invalidate(clientSheetProvider(widget.clientId))
        ..invalidate(proClientsProvider)
        ..invalidate(proHomeProvider)
        ..invalidate(billingSummaryProvider);
      showToast(context, pause ? 'Listo: $_first quedó en pausa.' : 'Listo: $_first puede volver a registrar.');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      key: const Key('client-access'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionLabel('Acceso'),
        Surface(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Muted(
                widget.paused
                    ? 'En pausa: ve su historial, pero no registra. Si se reactiva, sigue con su plan de siempre.'
                    : 'Si deja de venir, pausa su acceso: su plan y su historial se guardan.',
                size: 15,
              ),
              const SizedBox(height: 12),
              BrandButton(
                key: Key(widget.paused ? 'client-resume' : 'client-pause'),
                label: widget.paused ? 'Reactivar a $_first' : 'Pausar a $_first',
                icon: widget.paused ? Icons.play_arrow_rounded : Icons.pause_rounded,
                secondary: !widget.paused,
                height: 48,
                onTap: _busy ? null : _toggle,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _PausedPill extends StatelessWidget {
  const _PausedPill();

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      key: const Key('client-paused'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: g.muted, borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.pause_rounded, size: 15, color: g.mutedForeground),
          const SizedBox(width: 4),
          Flexible(
            child: Text('En pausa', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: g.mutedForeground)),
          ),
        ],
      ),
    );
  }
}

class _StatePill extends StatelessWidget {
  const _StatePill({required this.state});
  final ClientState state;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final (label, color) = switch (state) {
      ClientState.proposal => ('Propuesta por aprobar', b.primary),
      ClientState.attention => ('Necesita atención', b.danger),
      ClientState.noPlan => ('Sin plan', b.warning),
      ClientState.onTrack => ('Al día', b.success),
    };
    return Container(
      key: const Key('client-state'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
          const SizedBox(width: 6),
          Flexible(child: Text(label, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: color))),
        ],
      ),
    );
  }
}

/// Su plan: la rutina y la dieta activas (o armarlas), la propuesta por aprobar, quién lo lleva y cuánto cumple.
class _PlanCard extends ConsumerWidget {
  const _PlanCard({required this.clientId, required this.sheet, this.proposalId});
  final String clientId;
  final ClientSheet sheet;
  final String? proposalId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = context.grays;
    final first = sheet.name.split(' ').first;
    final m = ref.watch(activeMembershipProvider);
    // Como en Inicio: el entrenador arma rutinas y el nutricionista dietas; el entrenador también la dieta si
    // el cliente no tiene nutricionista (docs/API.md). Dueño o admin, lo que tengan.
    final role = m?.role;
    bool does(String d) => m?.disciplines.isEmpty != false || m!.disciplines.contains(d);
    final canRoutine = role != Role.nutritionist && does('training');
    final canDiet = (role != Role.trainer || sheet.nutritionist == null) && (role == Role.trainer || does('nutrition'));
    String pct(int? v) => v == null ? '—' : '$v %';
    final team = [
      if (sheet.trainer case final t?) 'Entrenador: $t',
      if (sheet.nutritionist case final n?) 'Nutrición: $n',
    ];
    return Surface(
      key: const Key('client-plan'),
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Eyebrow('Su plan'),
          const SizedBox(height: 6),
          _PlanRow(
            icon: Icons.fitness_center_rounded,
            kind: 'Rutina',
            name: sheet.routine,
            actionKey: const Key('client-build-routine'),
            editKey: const Key('client-edit-routine'),
            onBuild: canRoutine ? () => context.push('/pro/hilo', extra: 'Rutina para $first') : null,
            onEdit: canRoutine ? () => openPlanEditor(context, ref.read(servicesProvider).ai, clientId, DraftKind.routine) : null,
          ),
          Divider(height: 1, color: g.border.withValues(alpha: 0.7)),
          _PlanRow(
            icon: Icons.restaurant_rounded,
            kind: 'Dieta',
            name: sheet.diet,
            actionKey: const Key('client-build-diet'),
            editKey: const Key('client-edit-diet'),
            onBuild: canDiet ? () => context.push('/pro/hilo', extra: 'Dieta para $first') : null,
            onEdit: canDiet ? () => openPlanEditor(context, ref.read(servicesProvider).ai, clientId, DraftKind.diet) : null,
          ),
          if (sheet.state == ClientState.proposal && proposalId != null) ...[
            const SizedBox(height: 10),
            BrandButton(
              key: const Key('client-proposal'),
              label: 'Ver la propuesta',
              icon: Icons.auto_awesome_rounded,
              height: 48,
              onTap: () => context.push('/pro/propuesta/$proposalId'),
            ),
          ],
          const SizedBox(height: 10),
          Muted('Últimos 7 días: entrenó ${pct(sheet.workoutPct)} · comidas ${pct(sheet.dietPct)}', size: 14),
          if (team.isNotEmpty) ...[const SizedBox(height: 2), Muted(team.join(' · '), size: 14)],
          if (sheet.goal case final goal? when goal.trim().isNotEmpty) ...[
            const SizedBox(height: 2),
            Muted('Objetivo: $goal', size: 14),
          ],
        ],
      ),
    );
  }
}

class _PlanRow extends StatelessWidget {
  const _PlanRow({
    required this.icon,
    required this.kind,
    required this.name,
    required this.actionKey,
    required this.editKey,
    this.onBuild,
    this.onEdit,
  });
  final IconData icon;
  final String kind;
  final String? name;
  final Key actionKey;
  final Key editKey;
  final VoidCallback? onBuild;

  /// Editar el plan que ya tiene, a mano (abre el ajuste en la mesa de trabajo).
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final has = name != null && name!.isNotEmpty;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(color: has ? b.soft : g.secondary, borderRadius: BorderRadius.circular(12)),
            child: Icon(icon, size: 20, color: has ? b.primary : g.mutedForeground),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Muted(kind, size: 13),
                Text(
                  has ? name! : 'Sin ${kind.toLowerCase()}',
                  style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: has ? g.foreground : g.mutedForeground),
                ),
              ],
            ),
          ),
          if (!has && onBuild != null)
            TextButton(key: actionKey, onPressed: onBuild, child: Text('Armar ${kind.toLowerCase()}')),
          if (has && onEdit != null)
            TextButton.icon(
              key: editKey,
              onPressed: onEdit,
              icon: const Icon(Icons.edit_rounded, size: 18),
              label: Text('Editar', semanticsLabel: 'Editar ${kind.toLowerCase()}'),
            ),
        ],
      ),
    );
  }
}

class _Flag extends StatelessWidget {
  const _Flag(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(color: context.brand.warningSoft, borderRadius: BorderRadius.circular(14)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.warning_amber_rounded, size: 15, color: context.brand.warning),
        const SizedBox(width: 5),
        Text(text, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: context.brand.warning)),
      ],
    ),
  );
}
