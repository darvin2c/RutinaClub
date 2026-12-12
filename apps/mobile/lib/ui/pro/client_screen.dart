import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/tracking.dart';
import '../../pro/insights.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/trend_chart.dart';
import '../hilo/hilo.dart';
import 'pro_common.dart';

final progressSummaryProvider = FutureProvider.autoDispose.family<ProgressSummary, String>(
  (ref, id) => ref.watch(servicesProvider).insights.progressSummary(id),
);
final staffCheckinsProvider = FutureProvider.autoDispose.family<List<StaffCheckin>, String>(
  (ref, id) => ref.watch(servicesProvider).insights.checkins(id),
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
    return Scaffold(
      backgroundColor: g.canvas,
      body: RefreshIndicator(
        onRefresh: () async {
          ref
            ..invalidate(progressSummaryProvider(clientId))
            ..invalidate(staffCheckinsProvider(clientId))
            ..invalidate(staffProgressProvider(clientId));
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
                      const Muted('Progreso', size: 15),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 22),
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
                        for (final c in list) ...[_CheckinTile(item: c), const SizedBox(height: 10)],
                      ],
                    ),
            ),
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
      true => StatusColors.success,
      false => StatusColors.danger,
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
              Muted('kg · ${w.length} check-ins', size: 13.5),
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
      'up' => ('Sube', StatusColors.success, StatusColors.successSoft),
      'down' => ('Se cae', StatusColors.danger, StatusColors.dangerSoft),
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
class _CheckinTile extends StatelessWidget {
  const _CheckinTile({required this.item});
  final StaffCheckin item;

  @override
  Widget build(BuildContext context) {
    final c = item.checkin;
    final s = item.summary;
    final waist = c.measurements['waist'];
    final facts = [
      if (c.weightKg != null) '${decimal(c.weightKg)} kg',
      if (waist != null) 'cintura ${decimal(waist)} cm',
      if (c.photoUrls.isNotEmpty) c.photoUrls.length == 1 ? '1 foto' : '${c.photoUrls.length} fotos',
    ];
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
              if (item.reviewed) const Muted('Revisado', size: 13),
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
          ] else if (c.note != null && c.note!.trim().isNotEmpty) ...[
            const SizedBox(height: 10),
            Text('«${c.note!.trim()}»', style: const TextStyle(fontSize: 15, height: 1.4, fontStyle: FontStyle.italic)),
          ],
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
    decoration: BoxDecoration(color: StatusColors.warningSoft, borderRadius: BorderRadius.circular(14)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Icon(Icons.warning_amber_rounded, size: 15, color: StatusColors.warning),
        const SizedBox(width: 5),
        Text(text, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: StatusColors.warning)),
      ],
    ),
  );
}
