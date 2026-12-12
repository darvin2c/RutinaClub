import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/tracking.dart';
import '../../state/data.dart';
import '../../state/mode.dart';
import '../../state/session.dart' show modeProvider;
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../fx/rolling_number.dart';
import '../fx/skeleton.dart';
import '../fx/trend_chart.dart';
import '../food/nutrition.dart' show EmptyPlate, GrowBar;
import '../shell.dart';
import 'photo_viewer.dart';

export 'checkin_screen.dart';

/// Progreso: el peso en un gráfico que se traza (y se recorre con el dedo), cifras clave, medidas
/// con barras antes/ahora, fotos con comparador, récords y la línea de tiempo de check-ins.
class ProgressTab extends ConsumerStatefulWidget {
  const ProgressTab({super.key});

  @override
  ConsumerState<ProgressTab> createState() => _ProgressTabState();
}

class _ProgressTabState extends ConsumerState<ProgressTab> {
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final progress = ref.watch(progressProvider);
    final checkins = ref.watch(checkinsProvider);
    final b = context.brand;
    final list = checkins.value ?? const <Checkin>[];
    final p = progress.value;
    var i = 0;
    String? subtitle;
    if (p != null && p.weight.isNotEmpty) {
      subtitle = 'Desde ${shortDate(p.weight.first.date)} · ${list.length} ${list.length == 1 ? 'check-in' : 'check-ins'}';
    }
    return BrandBackdrop(
      scroll: _scroll,
      child: Stack(
        children: [
          Positioned.fill(
            child: RefreshIndicator(
              color: b.fill,
              onRefresh: () async {
                ref.invalidate(progressProvider);
                ref.invalidate(checkinsProvider);
                await ref.read(progressProvider.future).catchError((_) => const Progress());
              },
              child: ListView(
                key: const Key('progress-list'),
                controller: _scroll,
                padding: EdgeInsets.only(top: MediaQuery.paddingOf(context).top, bottom: 160),
                children: [
                  const TopBar(),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Entrance(
                          index: i++,
                          child: ScreenTitle(
                            eyebrow: 'Tu avance',
                            title: 'Progreso',
                            subtitle: subtitle,
                            trailing: BrandButton(
                              key: const Key('new-checkin'),
                              compact: true,
                              height: 46,
                              icon: Icons.add_rounded,
                              label: 'Check-in',
                              onTap: () => context.push('/progreso/checkin'),
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),
                        AsyncBody<Progress>(
                          value: progress,
                          onRetry: () => ref.invalidate(progressProvider),
                          loading: const _ProgressSkeleton(),
                          builder: (p) {
                            var j = i;
                            final latestFat = list.where((c) => c.bodyFatPct != null).firstOrNull?.bodyFatPct;
                            return Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                // Sin nada todavía: un solo estado vacío (el de check-ins, abajo),
                                // no tarjetas con ceros.
                                if (p.weight.isNotEmpty || list.isNotEmpty) ...[
                                  Entrance(
                                    index: j++,
                                    child: _WeightCard(points: p.weight),
                                  ),
                                  const SizedBox(height: 12),
                                  Entrance(
                                    index: j++,
                                    child: _StatsRow(checkins: list.length, records: p.records.length, fat: latestFat),
                                  ),
                                ],
                                if (p.measurements.isNotEmpty) ...[
                                  const SizedBox(height: 12),
                                  Entrance(
                                    index: j++,
                                    child: _MeasurementsCard(rows: p.measurements),
                                  ),
                                ],
                                if (p.photos.isNotEmpty) ...[
                                  const SizedBox(height: 12),
                                  Entrance(
                                    index: j++,
                                    child: _PhotosCard(photos: p.photos),
                                  ),
                                ],
                                if (p.records.isNotEmpty) ...[
                                  const SizedBox(height: 12),
                                  Entrance(
                                    index: j++,
                                    child: _RecordsCard(records: p.records),
                                  ),
                                ],
                              ],
                            );
                          },
                        ),
                        const SizedBox(height: 28),
                        const Padding(
                          padding: EdgeInsets.only(left: 4, bottom: 12),
                          child: Text(
                            'Tus check-ins',
                            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: -0.4),
                          ),
                        ),
                        AsyncBody<List<Checkin>>(
                          value: checkins,
                          onRetry: () => ref.invalidate(checkinsProvider),
                          loading: const Shimmer(child: Bone(height: 96, radius: 24)),
                          builder: (list) => list.isEmpty
                              ? const _EmptyCheckins()
                              : Column(
                                  children: [
                                    for (final (k, c) in list.indexed)
                                      Entrance(
                                        index: k.clamp(0, 6),
                                        child: _CheckinTile(c: c, first: k == 0, last: k == list.length - 1),
                                      ),
                                  ],
                                ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          StatusBarVeil(scroll: _scroll),
        ],
      ),
    );
  }
}

/// Peso: la cifra grande rueda (y muestra el punto que se recorre con el dedo), la diferencia
/// desde el inicio en una píldora y el gráfico.
class _WeightCard extends StatefulWidget {
  const _WeightCard({required this.points});
  final List<WeightPoint> points;

  @override
  State<_WeightCard> createState() => _WeightCardState();
}

class _WeightCardState extends State<_WeightCard> {
  int? _sel;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    // Dos check-ins el mismo día: cuenta el último.
    final pts = [
      ...{for (final p in widget.points) p.date: p}.values,
    ];
    if (pts.isEmpty) {
      return Surface(
        key: const Key('weight-card'),
        child: Row(
          children: [
            Container(
              width: 64,
              height: 64,
              decoration: BoxDecoration(shape: BoxShape.circle, color: b.soft),
              child: Icon(Icons.monitor_weight_outlined, color: b.softForeground, size: 30),
            ),
            const SizedBox(width: 16),
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Tu peso aparecerá aquí', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                  SizedBox(height: 4),
                  Muted('Regístralo en un check-in y verás la curva de tu avance.', size: 13),
                ],
              ),
            ),
          ],
        ),
      );
    }
    final shown = _sel == null ? pts.last : pts[_sel!];
    final diff = shown.kg - pts.first.kg;
    final down = diff <= 0;
    return Surface(
      key: const Key('weight-card'),
      padding: const EdgeInsets.fromLTRB(20, 18, 16, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Text(
                'PESO',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 1.4, color: g.mutedForeground),
              ),
              const Spacer(),
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 200),
                child: Text(
                  friendlyDate(shown.date),
                  key: ValueKey(_sel),
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              // En pantallas angostas la cifra se achica antes que cortarse.
              Expanded(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.bottomLeft,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      RollingNumber(
                        decimal(shown.kg),
                        key: const Key('weight-now'),
                        memory: 'progress.weight',
                        fromZero: true,
                        style: const TextStyle(fontSize: 56, fontWeight: FontWeight.w800, letterSpacing: -2.5),
                      ),
                      Padding(
                        padding: const EdgeInsets.only(left: 4, bottom: 6),
                        child: Text(
                          'kg',
                          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: g.mutedForeground),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              if (pts.length > 1 && (_sel ?? 1) != 0)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10, left: 8),
                  child: _DeltaPill(
                    text: '${down ? '−' : '+'}${decimal(diff.abs())} kg',
                    sub: 'desde ${shortDate(pts.first.date)}',
                    down: down,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          TrendChart(
            key: const Key('weight-chart'),
            memory: 'progress.chart',
            points: [for (final p in pts) (label: shortDate(p.date), value: p.kg)],
            format: (v) => decimal(v),
            onSelect: (i) => setState(() => _sel = i),
            semanticLabel:
                'Peso de ${decimal(pts.first.kg)} a ${decimal(pts.last.kg)} kilos entre ${shortDate(pts.first.date)} y ${shortDate(pts.last.date)}',
          ),
          if (pts.length > 2)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(Icons.swipe_rounded, size: 14, color: g.mutedForeground.withValues(alpha: 0.7)),
                  const SizedBox(width: 5),
                  Flexible(child: Muted('Desliza sobre la curva para ver cada fecha', size: 11, maxLines: 1)),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// "−1.8 kg desde 10 nov": bajar se ve en el tono de la marca; subir, neutro (no se juzga).
class _DeltaPill extends StatelessWidget {
  const _DeltaPill({required this.text, required this.sub, required this.down});
  final String text;
  final String sub;
  final bool down;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        Container(
          padding: const EdgeInsets.fromLTRB(6, 4, 10, 4),
          decoration: BoxDecoration(color: down ? b.soft : g.secondary, borderRadius: BorderRadius.circular(12)),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                down ? Icons.south_east_rounded : Icons.north_east_rounded,
                size: 15,
                color: down ? b.softForeground : g.mutedForeground,
              ),
              const SizedBox(width: 3),
              Text(
                text,
                style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: down ? b.softForeground : g.foreground),
              ),
            ],
          ),
        ),
        const SizedBox(height: 3),
        Text(
          sub,
          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: g.mutedForeground),
        ),
      ],
    );
  }
}

/// Tres cifras clave en mosaico: check-ins, récords y % de grasa.
class _StatsRow extends StatelessWidget {
  const _StatsRow({required this.checkins, required this.records, this.fat});
  final int checkins;
  final int records;
  final double? fat;

  @override
  Widget build(BuildContext context) {
    Widget tile(IconData icon, String value, String label) => Expanded(
      child: Surface(
        radius: 22,
        padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 20, color: context.brand.fill),
            const SizedBox(height: 10),
            RollingNumber(value, memory: 'progress.tile.${icon.codePoint}', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, letterSpacing: -0.8)),
            const SizedBox(height: 2),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.grays.mutedForeground),
            ),
          ],
        ),
      ),
    );
    return Row(
      children: [
        tile(Icons.fact_check_rounded, '$checkins', checkins == 1 ? 'check-in' : 'check-ins'),
        const SizedBox(width: 10),
        tile(Icons.emoji_events_rounded, '$records', records == 1 ? 'récord' : 'récords'),
        const SizedBox(width: 10),
        tile(Icons.water_drop_rounded, fat == null ? '–' : decimal(fat), '% de grasa'),
      ],
    );
  }
}

/// Medidas: antes y ahora con dos barras que crecen y la diferencia.
/// El último valor registrado de cada medida (los check-ins pueden traer solo algunas).
Map<String, double> latestMeasures(List<({String date, Map<String, double> values})> rows) => {for (final r in rows) ...r.values};

/// El primer valor registrado de cada medida.
Map<String, double> earliestMeasures(List<({String date, Map<String, double> values})> rows) => {
  for (final r in rows.reversed) ...r.values,
};

class _MeasurementsCard extends StatelessWidget {
  const _MeasurementsCard({required this.rows});
  final List<({String date, Map<String, double> values})> rows;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final first = rows.first;
    final last = rows.last;
    // Cada medida con su primer y su último valor conocidos: un check-in sin cadera no la borra.
    final start = earliestMeasures(rows);
    final end = latestMeasures(rows);
    final keys = measurementNames.keys.where((k) => end.containsKey(k)).toList();
    final top = [
      for (final k in keys) ...[start[k] ?? 0, end[k] ?? 0],
    ].fold<double>(1, (a, v) => v > a ? v : a);
    return Surface(
      key: const Key('measurements-card'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text('Medidas', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
              ),
              Muted('${shortDate(first.date)} → ${shortDate(last.date)}', size: 12),
            ],
          ),
          const SizedBox(height: 6),
          for (final (k, key) in keys.indexed)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Builder(
                builder: (context) {
                  final before = start[key];
                  final now = end[key];
                  final d = before != null && now != null ? now - before : null;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Expanded(
                            child: Text(
                              measurementNames[key]!,
                              style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700),
                            ),
                          ),
                          if (d != null && d.abs() >= 0.05)
                            Padding(
                              padding: const EdgeInsets.only(right: 8),
                              child: Text(
                                '${d < 0 ? '−' : '+'}${decimal(d.abs())}',
                                style: TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w800,
                                  color: d < 0 ? b.softForeground : g.mutedForeground,
                                ),
                              ),
                            ),
                          RollingNumber(
                            now == null ? '–' : decimal(now),
                            memory: 'progress.measure.$key',
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                          ),
                          Text(
                            ' cm',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      // Antes (fantasma) y ahora (marca).
                      GrowBar(
                        value: (before ?? 0) / top,
                        color: g.mutedForeground.withValues(alpha: 0.35),
                        track: g.track,
                        height: 5,
                        delay: k * 80,
                        memory: 'progress.measure.$key.before',
                      ),
                      const SizedBox(height: 4),
                      GrowBar(
                        value: (now ?? 0) / top,
                        color: b.fill,
                        track: g.track,
                        height: 7,
                        delay: k * 80 + 120,
                        memory: 'progress.measure.$key.now',
                      ),
                    ],
                  );
                },
              ),
            ),
          const SizedBox(height: 12),
          Row(
            children: [
              _Legend(color: g.mutedForeground.withValues(alpha: 0.35), text: 'Al inicio'),
              const SizedBox(width: 14),
              _Legend(color: b.fill, text: 'Ahora'),
            ],
          ),
        ],
      ),
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend({required this.color, required this.text});
  final Color color;
  final String text;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 10,
        height: 10,
        decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3)),
      ),
      const SizedBox(width: 6),
      Muted(text, size: 11.5),
    ],
  );
}

/// Fotos: con dos fechas o más, el comparador "antes / ahora"; debajo, todas en carrusel.
class _PhotosCard extends StatelessWidget {
  const _PhotosCard({required this.photos});
  final List<ProgressPhoto> photos;

  @override
  Widget build(BuildContext context) {
    final byDate = <String, List<ProgressPhoto>>{};
    for (final p in photos) {
      byDate.putIfAbsent(p.date, () => []).add(p);
    }
    final dates = byDate.keys.toList()..sort();
    final ordered = [for (final d in dates.reversed) ...byDate[d]!];
    return Surface(
      key: const Key('photos-card'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text('Fotos', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
              ),
              Muted('${photos.length} ${photos.length == 1 ? 'foto' : 'fotos'}', size: 12),
            ],
          ),
          if (dates.length >= 2) ...[
            const SizedBox(height: 12),
            CompareSlider(before: byDate[dates.first]!.first, after: byDate[dates.last]!.first),
          ],
          const SizedBox(height: 12),
          SizedBox(
            height: 132,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: ordered.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, k) {
                final p = ordered[k];
                return PopIn(
                  index: k.clamp(0, 6),
                  child: Pressable(
                    onTap: () => openPhotoViewer(context, ordered, k),
                    child: Hero(
                      tag: 'progress-photo-${p.url}',
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(16),
                        child: SizedBox(
                          width: 98,
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              ApiImage(p.url),
                              Positioned(
                                left: 0,
                                right: 0,
                                bottom: 0,
                                child: Container(
                                  padding: const EdgeInsets.fromLTRB(8, 14, 8, 6),
                                  decoration: const BoxDecoration(
                                    gradient: LinearGradient(
                                      begin: Alignment.topCenter,
                                      end: Alignment.bottomCenter,
                                      colors: [Color(0x00000000), Color(0x99000000)],
                                    ),
                                  ),
                                  child: Text(
                                    shortDate(p.date),
                                    style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// Récords: los más recientes primero; los de la última semana con "Nuevo". Se muestran 5 y el
/// resto se despliega.
class _RecordsCard extends StatefulWidget {
  const _RecordsCard({required this.records});
  final List<RecordRow> records;

  @override
  State<_RecordsCard> createState() => _RecordsCardState();
}

class _RecordsCardState extends State<_RecordsCard> {
  bool _all = false;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final sorted = [...widget.records]..sort((a, c) => c.date.compareTo(a.date));
    final shown = _all ? sorted : sorted.take(5).toList();
    // "Nuevo" solo para lo de la última sesión con récords.
    final newest = sorted.isEmpty ? '' : sorted.first.date;
    return Surface(
      key: const Key('records-card'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text('Récords', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
              ),
              Muted('${sorted.length} ejercicios', size: 12),
            ],
          ),
          const SizedBox(height: 6),
          AnimatedSize(
            duration: const Duration(milliseconds: 420),
            curve: Curves.easeOutCubic,
            alignment: Alignment.topCenter,
            child: Column(
              children: [
                for (final (k, r) in shown.indexed)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 7),
                    child: Row(
                      children: [
                        Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            gradient: k < 3 ? b.heroGradient : null,
                            color: k < 3 ? null : b.soft,
                            boxShadow: k < 3
                                ? b.lift
                                : null,
                          ),
                          child: Icon(Icons.emoji_events_rounded, size: 19, color: k < 3 ? b.fillForeground : b.softForeground),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                r.exerciseName,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, height: 1.25),
                              ),
                              const SizedBox(height: 2),
                              Row(
                                children: [
                                  Flexible(child: Muted(friendlyDate(r.date), size: 11.5, maxLines: 1)),
                                  if (r.date == newest) ...[
                                    const SizedBox(width: 6),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                      decoration: BoxDecoration(
                                        color: const Color(0xFFFFF1D6),
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: const Text(
                                        'NUEVO',
                                        style: TextStyle(
                                          fontSize: 9.5,
                                          fontWeight: FontWeight.w800,
                                          letterSpacing: 0.8,
                                          color: Color(0xFF9A5B00),
                                        ),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        // La marca no empuja al nombre fuera: con letra grande se achica.
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 120),
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Row(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            RollingNumber(decimal(r.weightKg), memory: 'progress.record.${r.exerciseName}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                            Text(
                              ' kg',
                              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
                            ),
                            Text(' × ${r.reps}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                          ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          if (sorted.length > 5)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Center(
                child: Pressable(
                  onTap: () => setState(() => _all = !_all),
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 44),
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    alignment: Alignment.center,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          _all ? 'Ver menos' : 'Ver los ${sorted.length}',
                          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: b.softForeground),
                        ),
                        AnimatedRotation(
                          turns: _all ? 0.5 : 0,
                          duration: const Duration(milliseconds: 300),
                          child: Icon(Icons.expand_more_rounded, color: b.softForeground),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Un check-in en la línea de tiempo: punto y línea a la izquierda, la tarjeta con sus cifras y,
/// si ya lo revisaron, el comentario del entrenador como burbuja.
class _CheckinTile extends StatelessWidget {
  const _CheckinTile({required this.c, required this.first, required this.last});
  final Checkin c;
  final bool first;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final reviewed = c.review != null;
    final chips = [
      if (c.weightKg != null) '${decimal(c.weightKg)} kg',
      if (c.bodyFatPct != null) '${decimal(c.bodyFatPct)} % grasa',
      for (final e in c.measurements.entries) '${measurementNames[e.key] ?? e.key} ${decimal(e.value)}',
    ];
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 26,
            child: Column(
              children: [
                Container(width: 2, height: 22, color: first ? Colors.transparent : g.track),
                Container(
                  width: 14,
                  height: 14,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: first ? b.heroGradient : null,
                    color: first ? null : g.card,
                    border: first ? null : Border.all(color: b.fill.withValues(alpha: 0.6), width: 2.5),
                    boxShadow: first ? [BoxShadow(color: b.glow, blurRadius: 8)] : null,
                  ),
                ),
                Expanded(child: Container(width: 2, color: last ? Colors.transparent : g.track)),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 12),
              // Tocarlo abre el mismo formulario para corregirlo o borrarlo.
              child: Semantics(
                button: true,
                label: 'Corregir el check-in del ${weekdayDate(c.date)}',
                child: Pressable(
                  key: Key('checkin-edit-${c.id}'),
                  scale: 0.98,
                  onTap: () => context.push('/progreso/checkin', extra: c),
                  child: Surface(
                    radius: 24,
                    padding: const EdgeInsets.fromLTRB(16, 14, 14, 14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(weekdayDate(c.date), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: reviewed ? context.brand.successSoft : context.brand.warningSoft,
                                borderRadius: BorderRadius.circular(9),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    reviewed ? Icons.done_all_rounded : Icons.schedule_rounded,
                                    size: 13,
                                    color: reviewed ? context.brand.success : context.brand.warning,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    reviewed ? 'Revisado' : 'En revisión',
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w800,
                                      color: reviewed ? context.brand.success : context.brand.warning,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 6),
                            Icon(Icons.edit_outlined, size: 17, color: g.mutedForeground),
                          ],
                        ),
                        if (chips.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              for (final t in chips)
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                  decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(10)),
                                  child: Text(
                                    t,
                                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
                                  ),
                                ),
                            ],
                          ),
                        ],
                        if ((c.note ?? '').isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Text('“${c.note!}”', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.35)),
                        ],
                        if (c.photoUrls.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          SizedBox(
                            height: 74,
                            child: Row(
                              children: [
                                for (final u in c.photoUrls)
                                  Padding(
                                    padding: const EdgeInsets.only(right: 6),
                                    child: ClipRRect(
                                      borderRadius: BorderRadius.circular(12),
                                      child: SizedBox(width: 58, child: ApiImage(u)),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                        if (reviewed) ...[
                          const SizedBox(height: 12),
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(
                                width: 30,
                                height: 30,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(shape: BoxShape.circle, gradient: b.heroGradient),
                                child: Text(
                                  initials(c.review!.byName),
                                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: b.fillForeground),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Container(
                                  padding: const EdgeInsets.fromLTRB(12, 9, 12, 10),
                                  decoration: BoxDecoration(
                                    color: b.soft,
                                    borderRadius: const BorderRadius.only(
                                      topRight: Radius.circular(16),
                                      bottomLeft: Radius.circular(16),
                                      bottomRight: Radius.circular(16),
                                      topLeft: Radius.circular(4),
                                    ),
                                  ),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        c.review!.byName,
                                        style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: b.softForeground),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(c.review!.comment, style: TextStyle(fontSize: 14, height: 1.35, color: g.foreground)),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Sin check-ins: invitación ilustrada al primero.
class _EmptyCheckins extends StatelessWidget {
  const _EmptyCheckins();

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Surface(
      child: Column(
        children: [
          const SizedBox(height: 6),
          EmptyPlate(color: b.fill, track: b.grays.track, icon: Icons.fact_check_rounded),
          const SizedBox(height: 14),
          const Text('Aún no tienes check-ins', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Consumer(
            builder: (context, ref, _) => Muted(
              ref.watch(modeProvider) == AppMode.direct
                  ? 'Una vez por semana: tu peso, medidas y fotos. Tu entrenador IA ajusta tu plan con eso.'
                  : 'Una vez por semana: tu peso, medidas y fotos. Tu equipo lo revisa y te comenta.',
              size: 13,
              align: TextAlign.center,
            ),
          ),
          const SizedBox(height: 16),
          BrandButton(icon: Icons.add_rounded, label: 'Hacer mi primer check-in', onTap: () => context.push('/progreso/checkin')),
        ],
      ),
    );
  }
}

class _ProgressSkeleton extends StatelessWidget {
  const _ProgressSkeleton();

  @override
  Widget build(BuildContext context) => const Shimmer(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Bone(height: 300, radius: 28),
        SizedBox(height: 12),
        Row(
          children: [
            Expanded(child: Bone(height: 96, radius: 22)),
            SizedBox(width: 10),
            Expanded(child: Bone(height: 96, radius: 22)),
            SizedBox(width: 10),
            Expanded(child: Bone(height: 96, radius: 22)),
          ],
        ),
        SizedBox(height: 12),
        Bone(height: 200, radius: 28),
      ],
    ),
  );
}
