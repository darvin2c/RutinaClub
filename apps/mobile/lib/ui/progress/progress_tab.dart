import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/json.dart';
import '../../models/tracking.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../food/photo_screen.dart';
import '../shell.dart';

class ProgressTab extends ConsumerWidget {
  const ProgressTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final progress = ref.watch(progressProvider);
    final checkins = ref.watch(checkinsProvider);
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(progressProvider);
        ref.invalidate(checkinsProvider);
      },
      child: ListView(
        padding: const EdgeInsets.only(bottom: 24),
        children: [
          const TopBar(),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 10, 18, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    const Expanded(
                      child: Text('Progreso', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.4)),
                    ),
                    FilledButton.icon(
                      key: const Key('new-checkin'),
                      style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
                      onPressed: () => context.push('/progreso/checkin'),
                      icon: const Icon(Icons.add_rounded),
                      label: const Text('Check-in'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                AsyncBody<Progress>(
                  value: progress,
                  onRetry: () => ref.invalidate(progressProvider),
                  builder: (p) => Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _WeightCard(points: p.weight),
                      if (p.measurements.isNotEmpty) ...[const SizedBox(height: 12), _MeasurementsCard(rows: p.measurements)],
                      if (p.photos.isNotEmpty) ...[const SizedBox(height: 12), _PhotosCard(photos: p.photos)],
                      if (p.records.isNotEmpty) ...[const SizedBox(height: 12), _RecordsCard(records: p.records)],
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const SectionTitle('Tus check-ins'),
                AsyncBody<List<Checkin>>(
                  value: checkins,
                  onRetry: () => ref.invalidate(checkinsProvider),
                  builder: (list) => list.isEmpty
                      ? const Panel(child: Text('Aún no tienes check-ins. Haz el primero para ver tu avance.'))
                      : Column(children: [for (final c in list) _CheckinCard(c: c)]),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _WeightCard extends StatelessWidget {
  const _WeightCard({required this.points});
  final List<WeightPoint> points;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    if (points.isEmpty) {
      return const Panel(child: Text('Registra tu peso en un check-in para ver el gráfico.'));
    }
    final first = points.first.kg;
    final last = points.last.kg;
    final diff = last - first;
    final ys = points.map((p) => p.kg);
    final minY = (ys.reduce((a, b) => a < b ? a : b) - 1).floorToDouble();
    final maxY = (ys.reduce((a, b) => a > b ? a : b) + 1).ceilToDouble();
    final yStep = ((maxY - minY) / 4).ceilToDouble().clamp(1, 1000).toDouble();
    return Panel(
      key: const Key('weight-card'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text('${decimal(last)} kg', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)),
              const SizedBox(width: 8),
              if (points.length > 1)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Muted('${diff <= 0 ? '−' : '+'}${decimal(diff.abs())} kg desde ${shortDate(points.first.date)}'),
                ),
            ],
          ),
          const SizedBox(height: 12),
          SizedBox(
            height: 160,
            child: LineChart(
              LineChartData(
                minY: minY,
                maxY: maxY,
                gridData: FlGridData(
                  drawVerticalLine: false,
                  horizontalInterval: yStep,
                  getDrawingHorizontalLine: (_) => FlLine(color: g.border, strokeWidth: 1),
                ),
                borderData: FlBorderData(show: false),
                titlesData: FlTitlesData(
                  topTitles: const AxisTitles(),
                  rightTitles: const AxisTitles(),
                  leftTitles: AxisTitles(
                    sideTitles: SideTitles(
                      showTitles: true,
                      reservedSize: 36,
                      interval: yStep,
                      getTitlesWidget: (v, meta) => Text(decimal(v), style: TextStyle(fontSize: 10, color: g.mutedForeground)),
                    ),
                  ),
                  bottomTitles: AxisTitles(
                    sideTitles: SideTitles(
                      showTitles: true,
                      interval: 1,
                      getTitlesWidget: (v, meta) {
                        final i = v.round();
                        if (i < 0 || i >= points.length || v != i.toDouble()) return const SizedBox.shrink();
                        if (points.length > 6 && i % (points.length ~/ 4) != 0 && i != points.length - 1) {
                          return const SizedBox.shrink();
                        }
                        return Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(shortDate(points[i].date), style: TextStyle(fontSize: 10, color: g.mutedForeground)),
                        );
                      },
                    ),
                  ),
                ),
                lineBarsData: [
                  LineChartBarData(
                    spots: [for (var i = 0; i < points.length; i++) FlSpot(i.toDouble(), points[i].kg)],
                    isCurved: true,
                    curveSmoothness: 0.25,
                    color: StatusColors.data,
                    barWidth: 3,
                    dotData: const FlDotData(show: true),
                    belowBarData: BarAreaData(show: true, color: StatusColors.data.withValues(alpha: 0.08)),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _MeasurementsCard extends StatelessWidget {
  const _MeasurementsCard({required this.rows});
  final List<({String date, Map<String, double> values})> rows;

  @override
  Widget build(BuildContext context) {
    final first = rows.first;
    final last = rows.last;
    final keys = measurementNames.keys.where((k) => last.values.containsKey(k) || first.values.containsKey(k)).toList();
    return Panel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Medidas', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          Muted('${shortDate(first.date)} → ${shortDate(last.date)}', size: 12),
          const SizedBox(height: 8),
          for (final k in keys)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                children: [
                  Expanded(child: Text(measurementNames[k]!)),
                  Muted(first.values[k] == null ? '–' : '${decimal(first.values[k])} cm', size: 13),
                  const SizedBox(width: 8),
                  const Icon(Icons.arrow_forward_rounded, size: 14),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 64,
                    child: Text(
                      last.values[k] == null ? '–' : '${decimal(last.values[k])} cm',
                      textAlign: TextAlign.end,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _PhotosCard extends StatelessWidget {
  const _PhotosCard({required this.photos});
  final List<ProgressPhoto> photos;

  @override
  Widget build(BuildContext context) {
    final byDate = <String, List<ProgressPhoto>>{};
    for (final p in photos) {
      byDate.putIfAbsent(p.date, () => []).add(p);
    }
    final dates = byDate.keys.toList()..sort((a, b) => b.compareTo(a));
    return Panel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Fotos', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          for (final d in dates) ...[
            const SizedBox(height: 8),
            Muted(mediumDate(d), size: 12),
            const SizedBox(height: 6),
            SizedBox(
              height: 120,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  for (final p in byDate[d]!)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: SizedBox(width: 90, child: ApiImage(p.url)),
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

class _RecordsCard extends StatelessWidget {
  const _RecordsCard({required this.records});
  final List<RecordRow> records;

  @override
  Widget build(BuildContext context) => Panel(
        key: const Key('records-card'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Récords', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            const SizedBox(height: 4),
            for (final r in records)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [Text(r.exerciseName), Muted(shortDate(r.date), size: 11)],
                      ),
                    ),
                    Text('${decimal(r.weightKg)} kg × ${r.reps}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  ],
                ),
              ),
          ],
        ),
      );
}

class _CheckinCard extends StatelessWidget {
  const _CheckinCard({required this.c});
  final Checkin c;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final parts = [
      if (c.weightKg != null) '${decimal(c.weightKg)} kg',
      if (c.bodyFatPct != null) '${decimal(c.bodyFatPct)} % grasa',
      for (final e in c.measurements.entries) '${measurementNames[e.key] ?? e.key} ${decimal(e.value)}',
    ];
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Panel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(child: Text(mediumDate(c.date), style: const TextStyle(fontWeight: FontWeight.w700))),
                Muted(c.review == null ? 'Sin revisar' : 'Revisado', size: 12),
              ],
            ),
            if (parts.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Muted(parts.join(' · '), size: 12)),
            if ((c.note ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(c.note!)),
            if (c.photoUrls.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: SizedBox(
                  height: 80,
                  child: Row(
                    children: [
                      for (final u in c.photoUrls)
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ClipRRect(borderRadius: BorderRadius.circular(10), child: SizedBox(width: 60, child: ApiImage(u))),
                        ),
                    ],
                  ),
                ),
              ),
            if (c.review != null) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(14)),
                child: Text.rich(
                  TextSpan(
                    style: TextStyle(color: b.softForeground),
                    children: [
                      TextSpan(text: '${c.review!.byName}: ', style: const TextStyle(fontWeight: FontWeight.w700)),
                      TextSpan(text: c.review!.comment),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Nuevo check-in: peso, % grasa, medidas, hasta 3 fotos y nota.
class CheckinScreen extends ConsumerStatefulWidget {
  const CheckinScreen({super.key});

  @override
  ConsumerState<CheckinScreen> createState() => _CheckinScreenState();
}

class _CheckinScreenState extends ConsumerState<CheckinScreen> {
  final _weight = TextEditingController();
  final _fat = TextEditingController();
  final _note = TextEditingController();
  final _measures = {for (final k in measurementNames.keys) k: TextEditingController()};
  final List<UploadImage> _photos = [];
  bool _busy = false;
  String? _error;

  double? _num(TextEditingController c) => double.tryParse(c.text.trim().replaceAll(',', '.'));

  Future<void> _addPhoto() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('Tomar foto'),
              onTap: () => Navigator.pop(context, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Elegir de la galería'),
              onTap: () => Navigator.pop(context, ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (source == null) return;
    final img = await ref.read(pickImageProvider)(source);
    if (img != null && mounted) setState(() => _photos.add(img));
  }

  Future<void> _save() async {
    final measurements = <String, double>{};
    _measures.forEach((k, c) {
      final v = _num(c);
      if (v != null) measurements[k] = v;
    });
    final input = CheckinInput(
      date: dayKey(DateTime.now()),
      weightKg: _num(_weight),
      bodyFatPct: _num(_fat),
      measurements: measurements,
      note: _note.text,
    );
    if (input.weightKg == null && measurements.isEmpty && _photos.isEmpty && _note.text.trim().isEmpty) {
      setState(() => _error = 'Escribe al menos tu peso, una medida o agrega una foto.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(servicesProvider).tracking.createCheckin(input, _photos);
      ref.invalidate(checkinsProvider);
      ref.invalidate(progressProvider);
      if (mounted) {
        context.toast('Check-in enviado. Tu equipo lo revisará.');
        context.canPop() ? context.pop() : context.go('/progreso');
      }
    } catch (e) {
      if (mounted) setState(() => _error = ApiException.from(e).message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _numField(TextEditingController c, String label, String suffix, {Key? key}) => TextField(
        key: key,
        controller: c,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
        decoration: InputDecoration(labelText: label, suffixText: suffix),
      );

  @override
  Widget build(BuildContext context) {
    final inactive = ref.watch(activeMembershipProvider)?.inactive ?? false;
    final g = context.grays;
    return Scaffold(
      appBar: AppBar(title: const Text('Nuevo check-in')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          children: [
            Muted(longDay(DateTime.now())),
            const SizedBox(height: 12),
            if (inactive) const Notice(text: 'Tu membresía está inactiva: no puedes enviar check-ins.'),
            Row(
              children: [
                Expanded(child: _numField(_weight, 'Peso', 'kg', key: const Key('checkin-weight'))),
                const SizedBox(width: 12),
                Expanded(child: _numField(_fat, '% grasa', '%')),
              ],
            ),
            const SizedBox(height: 16),
            const SectionTitle('Medidas (opcional)'),
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              childAspectRatio: 2.8,
              children: [for (final e in measurementNames.entries) _numField(_measures[e.key]!, e.value, 'cm')],
            ),
            const SizedBox(height: 16),
            SectionTitle('Fotos (${_photos.length}/3)'),
            Row(
              children: [
                for (var i = 0; i < _photos.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: Stack(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: Image.memory(_photos[i].bytes, width: 80, height: 100, fit: BoxFit.cover),
                        ),
                        Positioned(
                          right: 2,
                          top: 2,
                          child: InkWell(
                            onTap: () => setState(() => _photos.removeAt(i)),
                            child: const CircleAvatar(radius: 12, backgroundColor: Colors.black54, child: Icon(Icons.close, size: 14, color: Colors.white)),
                          ),
                        ),
                      ],
                    ),
                  ),
                if (_photos.length < 3)
                  InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: _addPhoto,
                    child: Container(
                      width: 80,
                      height: 100,
                      decoration: BoxDecoration(border: Border.all(color: g.input), borderRadius: BorderRadius.circular(12)),
                      child: Icon(Icons.add_a_photo_outlined, color: g.mutedForeground),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _note,
              maxLines: 3,
              decoration: const InputDecoration(labelText: '¿Cómo te sentiste esta semana?'),
            ),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
            ],
            const SizedBox(height: 20),
            FilledButton(
              key: const Key('checkin-save'),
              onPressed: _busy || inactive ? null : _save,
              child: Text(_busy ? 'Enviando…' : 'Enviar check-in'),
            ),
          ],
        ),
      ),
    );
  }
}
