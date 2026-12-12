import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../catalog/districts.dart';
import '../../catalog/models.dart';
import '../../core/theme/app_theme.dart';
import '../../state/catalog.dart';
import '../common.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import 'catalog_common.dart';

/// Profesionales (prototipo `catalogo.html`): buscar por lo que necesita, sin precios. El orden lo
/// pone la API (puntuación, cumplimiento, respuesta y cercanía); no hay forma de pagar para subir.
class CatalogScreen extends ConsumerStatefulWidget {
  const CatalogScreen({super.key, this.joint, this.goal});

  /// La articulación por la que el entrenador IA sugirió buscar ("rodilla").
  final String? joint;
  final String? goal;

  @override
  ConsumerState<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends ConsumerState<CatalogScreen> {
  late CatalogQuery _query = CatalogQuery(joint: widget.joint, goal: widget.goal);
  late final _text = TextEditingController();
  Timer? _debounce;
  var _scrolled = false;

  @override
  void didUpdateWidget(CatalogScreen old) {
    super.didUpdateWidget(old);
    // Llegó otra sugerencia del entrenador (la pestaña ya estaba abierta).
    if (old.joint != widget.joint || old.goal != widget.goal) {
      setState(() => _query = _query.copyWith(joint: widget.joint, goal: widget.goal, clearJoint: widget.joint == null));
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _text.dispose();
    super.dispose();
  }

  void _typed(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (mounted) setState(() => _query = _query.copyWith(q: v));
    });
  }

  Future<void> _pickGoal() async {
    final picked = await _pick<String>(
      title: '¿Qué quieres lograr?',
      options: goalLabels.keys.toList(),
      label: goalLabel,
      selected: _query.goal,
    );
    if (picked == null || !mounted) return;
    setState(() => _query = picked == _query.goal ? _query.copyWith(clearGoal: true) : _query.copyWith(goal: picked));
  }

  Future<void> _pickSpecialty() async {
    final picked = await _pick<String>(
      title: '¿Con qué te ayuda?',
      options: specialtyLabels.keys.toList(),
      label: specialtyLabel,
      selected: _query.specialty,
    );
    if (picked == null || !mounted) return;
    setState(
      () => _query = picked == _query.specialty ? _query.copyWith(clearSpecialty: true) : _query.copyWith(specialty: picked),
    );
  }

  Future<void> _pickRating() async {
    final picked = await _pick<double>(
      title: 'Puntuación',
      note: 'Solo quienes ya tienen reseñas: los nuevos no aparecen con este filtro.',
      options: ratingOptions,
      label: ratingLabel,
      leading: (_, on) => Icon(Icons.star_rounded, size: 18, color: on ? Colors.white : const Color(0xFFF59E0B)),
      selected: _query.minRating,
    );
    if (picked == null || !mounted) return;
    setState(
      () => _query = picked == _query.minRating ? _query.copyWith(clearMinRating: true) : _query.copyWith(minRating: picked),
    );
  }

  Future<void> _pickDistrict() async {
    final picked = await _pick<String>(
      title: '¿Dónde entrenas?',
      options: limaDistricts,
      label: (d) => d,
      selected: _query.district,
    );
    if (picked == null || !mounted) return;
    setState(
      () => _query = picked == _query.district ? _query.copyWith(clearDistrict: true) : _query.copyWith(district: picked),
    );
  }

  void _cycleModality() => setState(
    () => _query = switch (_query.modality) {
      null => _query.copyWith(modality: 'presencial'),
      'presencial' => _query.copyWith(modality: 'online'),
      _ => _query.copyWith(clearModality: true),
    },
  );

  Future<T?> _pick<T>({
    required String title,
    required List<T> options,
    required String Function(T) label,
    required T? selected,
    String? note,
    Widget Function(T, bool selected)? leading,
  }) => showGlassSheet<T>(
    context,
    builder: (context) => ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.6),
      child: Padding(
        padding: sheetPadding,
        child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: EdgeInsets.fromLTRB(4, 4, 4, note == null ? 14 : 4),
            child: Text(title, style: RcFont.title(22, color: context.grays.foreground)),
          ),
          if (note != null) Padding(padding: const EdgeInsets.fromLTRB(4, 0, 4, 14), child: Muted(note, size: 14)),
          Flexible(
            child: SingleChildScrollView(
              child: PillChoice<T>(
                options: options,
                selected: selected,
                label: label,
                leading: leading,
                onSelect: (v) => Navigator.of(context).pop(v),
              ),
            ),
          ),
        ],
      ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final q = _query;
    final results = ref.watch(catalogSearchProvider(q));
    final pending = ref.watch(myHireRequestsProvider).value?.where((r) => r.pending).firstOrNull;
    // Arriba, fijos: el título, el buscador y los filtros; abajo corren los resultados (nunca por
    // debajo de la hora). Al bajar, una línea separa la cabecera.
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          decoration: BoxDecoration(
            color: g.canvas,
            border: Border(bottom: BorderSide(color: _scrolled ? g.border : g.canvas)),
          ),
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(header: true, child: Text('Profesionales', style: RcFont.title(30, color: g.foreground))),
              const SizedBox(height: 12),
              TextField(
                key: const Key('catalog-search'),
                controller: _text,
                onChanged: _typed,
                textInputAction: TextInputAction.search,
                style: const TextStyle(fontSize: 16),
                decoration: InputDecoration(
                  hintText: 'Rodilla, bajar grasa, nutrición…',
                  prefixIcon: const Icon(Icons.search_rounded),
                  isDense: true,
                  filled: true,
                  fillColor: g.card,
                  contentPadding: const EdgeInsets.symmetric(vertical: 15),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide(color: g.border)),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide(color: g.border)),
                ),
              ),
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                clipBehavior: Clip.none,
                child: Row(
                  children: [
                    _FilterPill(
                      key: const Key('filter-goal'),
                      icon: Icons.track_changes_rounded,
                      label: q.goal == null ? 'Objetivo' : goalLabel(q.goal!),
                      on: q.goal != null,
                      onTap: _pickGoal,
                    ),
                    const SizedBox(width: 8),
                    _FilterPill(
                      key: const Key('filter-specialty'),
                      icon: Icons.workspace_premium_outlined,
                      label: q.specialty == null ? 'Especialidad' : specialtyLabel(q.specialty!),
                      on: q.specialty != null,
                      onTap: _pickSpecialty,
                    ),
                    const SizedBox(width: 8),
                    _FilterPill(
                      key: const Key('filter-rating'),
                      icon: Icons.star_outline_rounded,
                      label: q.minRating == null ? 'Puntuación' : ratingLabel(q.minRating!),
                      on: q.minRating != null,
                      onTap: _pickRating,
                    ),
                    const SizedBox(width: 8),
                    _FilterPill(
                      key: const Key('filter-district'),
                      icon: Icons.place_outlined,
                      label: q.district ?? 'Distrito',
                      on: q.district != null,
                      onTap: _pickDistrict,
                    ),
                    const SizedBox(width: 8),
                    _FilterPill(
                      key: const Key('filter-modality'),
                      clears: false,
                      icon: Icons.videocam_outlined,
                      label: switch (q.modality) {
                        'presencial' => 'Presencial',
                        'online' => 'Online',
                        _ => 'Presencial y online',
                      },
                      on: q.modality != null,
                      onTap: _cycleModality,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: NotificationListener<ScrollUpdateNotification>(
            onNotification: (n) {
              final scrolled = n.metrics.pixels > 2;
              if (scrolled != _scrolled) setState(() => _scrolled = scrolled);
              return false;
            },
            child: RefreshIndicator(
              onRefresh: () async {
                ref
                  ..invalidate(catalogSearchProvider(q))
                  ..invalidate(myHireRequestsProvider);
                await ref.read(catalogSearchProvider(q).future).catchError((_) => const CatalogPage<ProCard>([]));
              },
              child: ListView(
                key: const Key('catalog'),
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 140),
                children: [
                  if (q.joint != null) ...[
                    _CoachHint(
                      joint: jointLabels[q.joint] ?? q.joint!,
                      onClear: () => setState(() => _query = _query.copyWith(clearJoint: true)),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (pending != null) ...[_PendingRequest(request: pending), const SizedBox(height: 12)],
                  AsyncBody<CatalogPage<ProCard>>(
                    value: results,
                    onRetry: () => ref.invalidate(catalogSearchProvider(q)),
                    loading: const SkeletonRows(rows: 3),
                    builder: (page) {
                      final list = page.items;
                      if (list.isEmpty) return _Empty(filtered: !q.isEmpty);
                      final n = list.length;
                      final count = '$n ${n == 1 ? 'profesional' : 'profesionales'}${q.district == null ? '' : ' cerca de ${q.district}'}';
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(4, 0, 4, 10),
                            child: Text(count, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: g.mutedForeground)),
                          ),
                          for (final c in list) ...[
                            ProCardTile(card: c, onTap: () => context.push('/profesional/${c.userId}')),
                            const SizedBox(height: 10),
                          ],
                          const SizedBox(height: 8),
                          const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 4),
                            child: Muted(
                              'El orden sale de sus reseñas, de cuánto cumplen sus clientes, de qué tan rápido responden y de qué tan cerca están. Nadie paga por aparecer primero.',
                              size: 13,
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _FilterPill extends StatelessWidget {
  const _FilterPill({super.key, required this.label, required this.on, required this.onTap, this.icon, this.clears = true});
  final String label;

  /// Activo, tocarlo lo quita (la modalidad, en cambio, rota).
  final bool clears;
  final bool on;
  final VoidCallback onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final ink = inkOf(context);
    return Semantics(
      button: true,
      selected: on,
      child: Material(
        color: on ? ink : g.card,
        shape: StadiumBorder(side: BorderSide(color: on ? ink : g.border)),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: Padding(
            padding: EdgeInsets.fromLTRB(icon == null ? 16 : 12, 12, 16, 12),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[Icon(icon, size: 18, color: on ? Colors.white : g.foreground), const SizedBox(width: 6)],
                Text(
                  label,
                  style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: on ? Colors.white : g.foreground),
                ),
                if (on && clears) ...[const SizedBox(width: 6), const Icon(Icons.close_rounded, size: 16, color: Colors.white)],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// "Tu entrenador IA sugirió buscar a alguien que trabaje con molestias de rodilla."
class _CoachHint extends StatelessWidget {
  const _CoachHint({required this.joint, required this.onClear});
  final String joint;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      key: const Key('catalog-coach-hint'),
      padding: const EdgeInsets.fromLTRB(16, 12, 6, 12),
      decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(18)),
      child: Row(
        children: [
          Container(
            width: 9,
            height: 9,
            decoration: BoxDecoration(color: context.brand.fill, borderRadius: BorderRadius.circular(2)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: [
                  const TextSpan(text: 'Tu entrenador IA sugirió buscar a alguien que trabaje con '),
                  TextSpan(text: 'molestias de $joint', style: const TextStyle(fontWeight: FontWeight.w800)),
                  const TextSpan(text: '.'),
                ],
              ),
              style: TextStyle(fontSize: 15, height: 1.35, color: g.foreground),
            ),
          ),
          IconButton(
            tooltip: 'Quitar este filtro',
            icon: Icon(Icons.close_rounded, size: 20, color: g.mutedForeground),
            onPressed: onClear,
          ),
        ],
      ),
    );
  }
}

/// La solicitud que espera respuesta: vuelve a su pantalla (y a su hilo corto).
class _PendingRequest extends StatelessWidget {
  const _PendingRequest({required this.request});
  final HireRequest request;

  @override
  Widget build(BuildContext context) => Material(
    color: context.grays.card,
    borderRadius: BorderRadius.circular(20),
    child: InkWell(
      key: const Key('catalog-pending'),
      borderRadius: BorderRadius.circular(20),
      onTap: () => context.push('/solicitud/${request.id}'),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 12, 14),
        child: Row(
          children: [
            Icon(Icons.hourglass_top_rounded, color: context.brand.fill),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Esperas la respuesta de ${request.toFirst}', style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                  const Muted('Mientras tanto puedes escribirle.', size: 14),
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

class _Empty extends StatelessWidget {
  const _Empty({required this.filtered});
  final bool filtered;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 28),
    child: Column(
      children: [
        Icon(Icons.person_search_rounded, size: 44, color: context.grays.mutedForeground),
        const SizedBox(height: 12),
        Text(
          filtered ? 'Nadie coincide con todo eso' : 'Todavía no hay profesionales aquí',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Muted(
          filtered ? 'Prueba quitando un filtro o con otras palabras.' : 'Vuelve pronto: se suman cada semana.',
          size: 14.5,
          align: TextAlign.center,
        ),
      ],
    ),
  );
}
