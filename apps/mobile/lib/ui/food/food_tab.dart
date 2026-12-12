import 'dart:async';

import 'package:animations/animations.dart';
import 'package:clock/clock.dart' as time;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/diet.dart';
import '../../state/data.dart';
import '../../state/mode.dart';
import '../../state/session.dart' show modeProvider;
import '../../state/services.dart';
import '../common.dart';
import '../../pro/models.dart' show DraftKind;
import '../direct/coach_screen.dart' show requestCoachPlan;
import '../direct/plan_edit_screen.dart' show EditMyPlanButton;
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../fx/rolling_number.dart';
import '../fx/skeleton.dart';
import '../shell.dart';
import 'nutrition.dart';

const defaultMeals = ['Desayuno', 'Media mañana', 'Almuerzo', 'Media tarde', 'Cena'];

/// Las comidas del plan, o las de siempre si no hay dieta.
List<String> mealNames(Diet? diet) => diet == null || diet.meals.isEmpty ? defaultMeals : diet.meals.map((m) => m.name).toList();

/// La comida que toca a esta hora según el plan.
String mealForNow(Diet? diet, DateTime now) {
  final names = mealNames(diet);
  if (diet == null || diet.meals.isEmpty) {
    final h = now.hour;
    return h < 10
        ? 'Desayuno'
        : h < 12
        ? 'Media mañana'
        : h < 15
        ? 'Almuerzo'
        : h < 18
        ? 'Media tarde'
        : 'Cena';
  }
  final minutes = now.hour * 60 + now.minute;
  var chosen = names.first;
  for (final m in diet.meals) {
    final p = m.time.split(':');
    final t = (int.tryParse(p.first) ?? 0) * 60 + (p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0);
    if (minutes >= t - 45) chosen = m.name;
  }
  return chosen;
}

/// Ícono de cada comida por su nombre (desayuno, almuerzo, cena…).
IconData mealIcon(String name) {
  final n = name.toLowerCase();
  if (n.contains('desayuno')) return Icons.wb_twilight_rounded;
  if (n.contains('almuerzo')) return Icons.lunch_dining_rounded;
  if (n.contains('cena')) return Icons.nightlight_round;
  if (n.contains('media') || n.contains('snack') || n.contains('merienda') || n.contains('lonche')) return Icons.cookie_rounded;
  return Icons.restaurant_rounded;
}

class FoodTab extends ConsumerStatefulWidget {
  const FoodTab({super.key, this.now});

  /// Hora fija para pruebas.
  final DateTime? now;

  @override
  ConsumerState<FoodTab> createState() => _FoodTabState();
}

class _FoodTabState extends ConsumerState<FoodTab> {
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final today = ref.watch(todayProvider);
    final plan = ref.watch(planProvider);
    final day = ref.watch(foodDayProvider(today));
    final groups = ref.watch(exchangeGroupsProvider).value ?? const {};
    final diet = plan.value?.diet;
    final now = widget.now ?? time.clock.now();
    final current = mealForNow(diet, now);
    final b = context.brand;
    final names = mealNames(diet);
    final entries = day.value?.entries ?? const <FoodLog>[];
    final others = entries.where((e) => !names.contains(e.mealName)).map((e) => e.mealName).toSet();
    var i = 0;
    return BrandBackdrop(
      scroll: _scroll,
      child: Stack(
        children: [
          Positioned.fill(
            child: RefreshIndicator(
              color: b.fill,
              onRefresh: () async {
                ref.invalidate(foodDayProvider(today));
                ref.invalidate(planProvider);
                await ref
                    .read(foodDayProvider(today).future)
                    .catchError((_) => FoodDay(date: today, entries: const [], totals: const Macros()));
              },
              child: ListView(
                key: const Key('food-list'),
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
                            eyebrow: DateFormat("EEEE d 'de' MMMM", 'es_PE').format(now),
                            title: 'Comer',
                            subtitle: diet == null ? null : dietSubtitle(diet),
                            // El directo edita su plan de comidas a mano (por alimentos; el de intercambios no).
                            trailing: diet != null && diet.meals.any((m) => m.items.isNotEmpty) && ref.watch(modeProvider) == AppMode.direct
                                ? const EditMyPlanButton(kind: DraftKind.diet)
                                : null,
                          ),
                        ),
                        // El directo sin dieta (p. ej. su entrenador IA armó la rutina y la dieta quedó pendiente).
                        if (plan.hasValue && diet == null && ref.watch(modeProvider) == AppMode.direct) ...[
                          const SizedBox(height: 18),
                          Entrance(index: i++, child: const _DirectNoDiet()),
                        ],
                        const SizedBox(height: 18),
                        Entrance(
                          index: i++,
                          child: AsyncBody<FoodDay>(
                            value: day,
                            onRetry: () => ref.invalidate(foodDayProvider(today)),
                            loading: const _DaySkeleton(),
                            builder: (d) => _DayCard(day: d, diet: diet, current: current),
                          ),
                        ),
                        if ((diet?.notes ?? '').isNotEmpty) ...[
                          const SizedBox(height: 14),
                          Entrance(
                            index: i++,
                            child: _CoachNote(text: diet!.notes!),
                          ),
                        ],
                        const SizedBox(height: 26),
                        Entrance(
                          index: i++,
                          child: const Padding(
                            padding: EdgeInsets.only(left: 4, bottom: 12),
                            child: Text(
                              'Comidas del día',
                              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: -0.4),
                            ),
                          ),
                        ),
                        for (final meal in names)
                          Entrance(
                            index: i++,
                            child: _MealCard(
                              name: meal,
                              planned: diet?.meals.where((m) => m.name == meal).firstOrNull,
                              groups: groups,
                              current: meal == current,
                              loading: !day.hasValue,
                              entries: entries.where((e) => e.mealName == meal).toList(),
                            ),
                          ),
                        // Lo registrado en comidas que no están en el plan.
                        for (final n in others)
                          Entrance(
                            index: i++,
                            child: _MealCard(
                              name: n,
                              groups: groups,
                              current: false,
                              entries: entries.where((e) => e.mealName == n).toList(),
                            ),
                          ),
                        const SizedBox(height: 8),
                        const Muted(
                          'Fuente: INS/CENAN, Tablas Peruanas de Composición de Alimentos 2023',
                          size: 11,
                          align: TextAlign.center,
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

/// Lo comido hoy contra la meta, con las dos formas de registrar.
class _DayCard extends ConsumerWidget {
  const _DayCard({required this.day, required this.diet, required this.current});
  final FoodDay day;
  final Diet? diet;
  final String current;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final targets = day.targets ?? diet?.targets;
    final left = targets == null ? null : targets.kcal - day.totals.kcal;
    return Surface(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text('Hoy', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
              ),
              if (left != null) KcalLeftChip(left: left),
            ],
          ),
          const SizedBox(height: 16),
          NutritionRow(
            totals: day.totals,
            targets: targets,
            memory: 'food',
            emptyText: 'Toma foto a tus platos o agrégalos a mano y lleva la cuenta del día.',
          ),
          const SizedBox(height: 18),
          // Lado a lado; si no entran enteros (pantalla angosta, letra grande), uno bajo el otro.
          LayoutBuilder(
            builder: (context, box) {
              final photo = BrandButton(
                key: const Key('food-photo'),
                icon: Icons.photo_camera_rounded,
                label: 'Foto del plato',
                onTap: () => context.push('/comer/foto'),
              );
              final add = BrandButton(
                key: const Key('food-add'),
                secondary: true,
                compact: true,
                icon: Icons.add_rounded,
                label: 'Agregar',
                onTap: () => showAddFood(context, ref, meal: current),
              );
              final scale = MediaQuery.textScalerOf(context).scale(100) / 100;
              if (box.maxWidth / scale < 290) {
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [photo, const SizedBox(height: 10), add]);
              }
              return Row(children: [Expanded(child: photo), const SizedBox(width: 10), add]);
            },
          ),
        ],
      ),
    );
  }
}

/// Indicaciones de la nutricionista para toda la dieta.
class _CoachNote extends StatelessWidget {
  const _CoachNote({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      decoration: BoxDecoration(
        color: b.soft.withValues(alpha: b.dark ? 0.6 : 0.9),
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: b.fill.withValues(alpha: 0.18)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(gradient: b.heroGradient, shape: BoxShape.circle),
            child: Icon(Icons.sticky_note_2_rounded, size: 18, color: b.fillForeground),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'INDICACIONES',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.2,
                    color: b.softForeground.withValues(alpha: 0.75),
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  text,
                  style: TextStyle(fontSize: 14, height: 1.35, fontWeight: FontWeight.w600, color: b.softForeground),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Una comida del plan: su hora, lo indicado (intercambios y ejemplo) y lo registrado.
class _MealCard extends ConsumerWidget {
  const _MealCard({
    required this.name,
    this.planned,
    required this.groups,
    required this.entries,
    required this.current,
    this.loading = false,
  });
  final String name;
  final Meal? planned;
  final Map<String, String> groups;
  final List<FoodLog> entries;

  /// Es la comida que toca ahora: va destacada.
  final bool current;
  final bool loading;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final g = b.grays;
    final kcal = entries.fold<double>(0, (s, e) => s + e.macros.kcal);
    final exchanges = planned?.exchanges.entries.where((e) => e.value > 0).toList() ?? const [];
    final time = planned?.time ?? '';
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 400),
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 12),
        decoration: BoxDecoration(
          color: g.card,
          borderRadius: BorderRadius.circular(26),
          border: Border.all(
            width: current ? 1.5 : 1,
            color: current ? b.fill.withValues(alpha: 0.45) : (b.dark ? Colors.white.withValues(alpha: 0.06) : g.border),
          ),
          boxShadow: current
              ? b.lift
              : b.softShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: current ? b.heroGradient : null,
                    color: current ? null : b.soft,
                    boxShadow: current ? b.lift : null,
                  ),
                  child: Icon(mealIcon(name), size: 21, color: current ? b.fillForeground : b.softForeground),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, letterSpacing: -0.2)),
                      // Con sus kcal a la derecha el espacio se acorta: AHORA baja de línea antes que desbordarse.
                      if (time.isNotEmpty || current)
                        Wrap(
                          spacing: 6,
                          runSpacing: 3,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            if (time.isNotEmpty)
                              Text(
                                time,
                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
                              ),
                            if (current)
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(8)),
                                child: Text(
                                  'AHORA',
                                  style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: 1, color: b.softForeground),
                                ),
                              ),
                          ],
                        ),
                    ],
                  ),
                ),
                if (entries.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(right: 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        RollingNumber(number(kcal), fromZero: false, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                        Padding(
                          padding: const EdgeInsets.only(left: 3, bottom: 1),
                          child: Text(
                            'kcal',
                            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: g.mutedForeground),
                          ),
                        ),
                      ],
                    ),
                  ),
                RoundIconButton(
                  icon: Icons.add_rounded,
                  tooltip: 'Agregar a $name',
                  size: 38,
                  filled: current,
                  onTap: () => showAddFood(context, ref, meal: name),
                ),
              ],
            ),
            if (exchanges.isNotEmpty || (planned?.exampleMenu ?? '').isNotEmpty) ...[
              const SizedBox(height: 10),
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final e in exchanges)
                      ExchangeChip(count: factorLabel(e.value), group: groups[e.key] ?? e.key),
                  ],
                ),
              ),
              if ((planned?.exampleMenu ?? '').isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 8, right: 6),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(top: 1),
                        child: Icon(Icons.lightbulb_outline_rounded, size: 15, color: g.mutedForeground),
                      ),
                      const SizedBox(width: 6),
                      Expanded(child: Muted(planned!.exampleMenu!, size: 13)),
                    ],
                  ),
                ),
            ],
            AnimatedSize(
              duration: const Duration(milliseconds: 380),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (entries.isNotEmpty) const SizedBox(height: 10),
                  for (final e in entries) _EntryRow(key: ValueKey(e.id), entry: e),
                  if (entries.isEmpty && !loading)
                    Padding(
                      padding: const EdgeInsets.only(top: 10, left: 56),
                      child: Text(
                        'Aún nada registrado',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: g.mutedForeground.withValues(alpha: 0.8)),
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Lo registrado: se toca para corregir la cantidad o la comida y se borra deslizando a la izquierda.
class _EntryRow extends ConsumerWidget {
  const _EntryRow({super.key, required this.entry});
  final FoodLog entry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final g = b.grays;
    final e = entry;
    final photo = e.source == 'photo';
    return Padding(
      padding: const EdgeInsets.only(right: 6, top: 4),
      child: Dismissible(
        key: ValueKey('dismiss-${e.id}'),
        direction: DismissDirection.endToStart,
        background: Container(
          alignment: Alignment.centerRight,
          padding: const EdgeInsets.only(right: 18),
          decoration: BoxDecoration(color: context.brand.dangerSoft, borderRadius: BorderRadius.circular(16)),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Borrar',
                style: TextStyle(fontWeight: FontWeight.w800, color: context.brand.danger),
              ),
              const SizedBox(width: 6),
              Icon(Icons.delete_outline_rounded, color: context.brand.danger),
            ],
          ),
        ),
        confirmDismiss: (_) async {
          HapticFeedback.mediumImpact();
          try {
            await ref.read(servicesProvider).food.deleteLog(e.id);
            ref.invalidate(foodDayProvider(e.date));
            return true;
          } catch (err) {
            if (context.mounted) context.toast(ApiException.from(err).message, error: true);
            return false;
          }
        },
        child: Material(
          color: g.card,
          child: InkWell(
            key: Key('food-entry-${e.id}'),
            borderRadius: BorderRadius.circular(16),
            onTap: () => showEditFood(context, ref, e),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(
                children: [
                  SizedBox(
                    width: 44,
                    height: 44,
                    child: photo && (e.photoUrl ?? '').isNotEmpty
                        ? ClipRRect(borderRadius: BorderRadius.circular(14), child: ApiImage(e.photoUrl!))
                        : MacroDonut(macros: e.macros),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          e.foodName,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${decimal(e.grams)} g · P ${decimal(e.macros.proteinG)} · C ${decimal(e.macros.carbsG)} · G ${decimal(e.macros.fatG)}',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: g.mutedForeground),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text('${number(e.macros.kcal)} kcal', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DaySkeleton extends StatelessWidget {
  const _DaySkeleton();

  @override
  Widget build(BuildContext context) => const Shimmer(child: Bone(height: 290, radius: 28));
}

/// Registro manual: buscar alimento → gramos o porción → comida. Hoja de vidrio que sube con
/// resorte y se acomoda sobre el teclado.
Future<void> showAddFood(BuildContext context, WidgetRef ref, {required String meal}) => showGlassSheet<void>(
  context,
  builder: (context) {
    final mq = MediaQuery.of(context);
    final room = mq.size.height - mq.viewInsets.bottom - mq.padding.top - 40;
    return SizedBox(
      height: (mq.size.height * 0.82).clamp(260.0, room),
      child: AddFoodSheet(meal: meal),
    );
  },
);

/// Corregir lo registrado: la misma hoja, con el alimento ya puesto; también se puede borrar.
Future<void> showEditFood(BuildContext context, WidgetRef ref, FoodLog entry) => showGlassSheet<void>(
  context,
  builder: (context) {
    final mq = MediaQuery.of(context);
    final room = mq.size.height - mq.viewInsets.bottom - mq.padding.top - 40;
    return SizedBox(
      height: (mq.size.height * 0.82).clamp(260.0, room),
      child: AddFoodSheet(meal: entry.mealName, entry: entry),
    );
  },
);

/// Buscar un alimento en la tabla. Devuelve el elegido.
class FoodSearch extends ConsumerStatefulWidget {
  const FoodSearch({super.key, required this.onPick, this.autofocus = true});
  final ValueChanged<Food> onPick;
  final bool autofocus;

  @override
  ConsumerState<FoodSearch> createState() => _FoodSearchState();
}

class _FoodSearchState extends ConsumerState<FoodSearch> {
  final _q = TextEditingController();
  List<Food> _results = const [];
  bool _busy = false;
  bool _searched = false;
  String? _error;
  int _seq = 0;

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _search(String q) async {
    final seq = ++_seq;
    if (q.trim().length < 2) {
      setState(() {
        _results = const [];
        _searched = false;
        _busy = false;
      });
      return;
    }
    await Future<void>.delayed(const Duration(milliseconds: 300));
    if (seq != _seq || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await ref.read(servicesProvider).food.searchFoods(q.trim());
      if (seq == _seq && mounted) {
        setState(() {
          _results = r;
          _searched = true;
        });
      }
    } catch (e) {
      if (seq == _seq && mounted) setState(() => _error = ApiException.from(e).message);
    } finally {
      if (seq == _seq && mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Column(
      children: [
        TextField(
          key: const Key('food-search'),
          controller: _q,
          autofocus: widget.autofocus,
          textInputAction: TextInputAction.search,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          decoration: InputDecoration(
            hintText: 'Busca: arroz, lomo saltado, plátano…',
            filled: true,
            fillColor: g.secondary,
            prefixIcon: Icon(Icons.search_rounded, color: g.mutedForeground),
            suffixIcon: _busy
                ? Padding(
                    padding: const EdgeInsets.only(right: 14),
                    child: PulseDots(color: b.fill, size: 5),
                  )
                : null,
            suffixIconConstraints: const BoxConstraints(minWidth: 40, minHeight: 20),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(18),
              borderSide: BorderSide(color: b.fill, width: 1.5),
            ),
            contentPadding: const EdgeInsets.symmetric(vertical: 16),
          ),
          onChanged: _search,
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Notice(text: _error!, kind: NoticeKind.danger),
          ),
        const SizedBox(height: 6),
        Expanded(
          child: _results.isEmpty
              ? _SearchHint(
                  notFound: _searched,
                  onSuggest: (q) {
                    _q.text = q;
                    _q.selection = TextSelection.collapsed(offset: q.length);
                    _search(q);
                  },
                )
              : ListView.builder(
                  padding: const EdgeInsets.only(top: 4, bottom: 8),
                  itemCount: _results.length,
                  itemBuilder: (context, i) {
                    final f = _results[i];
                    return Entrance(
                      key: ValueKey('${_seq}_${f.id}'),
                      index: i.clamp(0, 8),
                      dy: 14,
                      child: Pressable(
                        scale: 0.98,
                        haptic: false,
                        onTap: () {
                          HapticFeedback.selectionClick();
                          widget.onPick(f);
                        },
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.fromLTRB(8, 8, 14, 8),
                          decoration: BoxDecoration(
                            color: b.dark ? Colors.white.withValues(alpha: 0.04) : g.secondary.withValues(alpha: 0.55),
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: Row(
                            children: [
                              MacroDonut(macros: f.per100g),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      f.name,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, height: 1.25),
                                    ),
                                    const SizedBox(height: 3),
                                    Row(
                                      children: [
                                        if (f.isDish) ...[
                                          // Con la letra grande y poco ancho, «PLATO» se achica antes de salirse.
                                          Flexible(
                                            child: FittedBox(
                                              fit: BoxFit.scaleDown,
                                              alignment: Alignment.centerLeft,
                                              child: Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                                decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(6)),
                                                child: Text(
                                                  'PLATO',
                                                  style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, letterSpacing: 0.8, color: b.softForeground),
                                                ),
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 6),
                                        ],
                                        Flexible(
                                          flex: 3,
                                          child: Text(
                                            'P ${decimal(f.per100g.proteinG)} · C ${decimal(f.per100g.carbsG)} · G ${decimal(f.per100g.fatG)}',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: g.mutedForeground),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 10),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(
                                    number(f.per100g.kcal),
                                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, fontFeatures: [FontFeature.tabularFigures()]),
                                  ),
                                  Text(
                                    'kcal/100 g',
                                    style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: g.mutedForeground),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

/// Antes de buscar: qué hay y unas sugerencias de un toque. Si no hubo resultados, lo dice.
class _SearchHint extends StatelessWidget {
  const _SearchHint({required this.notFound, required this.onSuggest});
  final bool notFound;
  final ValueChanged<String> onSuggest;

  static const _suggestions = ['Arroz', 'Pollo', 'Huevo', 'Palta', 'Plátano', 'Avena', 'Lomo saltado', 'Yogurt'];

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return SingleChildScrollView(
      padding: const EdgeInsets.only(top: 22, bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Entrance(
            index: 0,
            child: Row(
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(shape: BoxShape.circle, color: notFound ? context.brand.warningSoft : b.soft),
                  child: Icon(
                    notFound ? Icons.search_off_rounded : Icons.restaurant_rounded,
                    size: 20,
                    color: notFound ? context.brand.warning : b.softForeground,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    notFound
                        ? 'No encontramos ese alimento. Prueba con otra palabra o una de estas:'
                        : 'Alimentos y platos peruanos con sus macros. Escribe o toca uno:',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: g.mutedForeground, height: 1.35),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final (i, s) in _suggestions.indexed)
                PopIn(
                  index: i + 1,
                  child: Pill(label: s, selected: false, onTap: () => onSuggest(s.toLowerCase())),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class AddFoodSheet extends ConsumerStatefulWidget {
  const AddFoodSheet({super.key, required this.meal, this.entry});
  final String meal;

  /// Lo registrado que se corrige: el alimento queda fijo y se cambian la cantidad y la comida.
  final FoodLog? entry;

  @override
  ConsumerState<AddFoodSheet> createState() => _AddFoodSheetState();
}

class _AddFoodSheetState extends ConsumerState<AddFoodSheet> {
  late String _meal = widget.meal;
  Food? _food;
  Portion? _portion;
  double _count = 1;
  final _grams = TextEditingController(text: '100');
  bool _busy = false;
  bool _deleting = false;

  /// Ya tocó la cantidad: el alimento que llega de la tabla no se la cambia.
  bool _touched = false;

  @override
  void initState() {
    super.initState();
    final e = widget.entry;
    if (e == null) return;
    // Mientras llega el alimento de la tabla, sus macros por 100 g salen de lo registrado.
    final k = e.grams > 0 ? 100 / e.grams : 0.0;
    _food = Food(
      id: e.foodId,
      name: e.foodName,
      group: '',
      per100g: Macros(kcal: e.macros.kcal * k, proteinG: e.macros.proteinG * k, carbsG: e.macros.carbsG * k, fatG: e.macros.fatG * k),
    );
    _grams.text = decimal(e.grams);
    unawaited(_loadFood(e));
  }

  Future<void> _loadFood(FoodLog e) async {
    try {
      final f = await ref.read(servicesProvider).food.food(e.foodId);
      if (!mounted || _touched) return;
      setState(() {
        _food = f;
        // Si lo registrado es un número de porciones (de a media), se muestra así; si no, en gramos.
        for (final p in f.portions) {
          final n = p.grams > 0 ? e.grams / p.grams : 0;
          if (n >= 0.5 && ((n * 2) - (n * 2).round()).abs() < 0.01) {
            _portion = p;
            _count = (n * 2).round() / 2;
            return;
          }
        }
      });
    } catch (_) {
      // Sin la tabla se corrige en gramos, con los macros de lo registrado.
    }
  }

  Future<void> _delete() async {
    final e = widget.entry!;
    setState(() => _deleting = true);
    try {
      await ref.read(servicesProvider).food.deleteLog(e.id);
      ref.invalidate(foodDayProvider(e.date));
      HapticFeedback.mediumImpact();
      if (mounted) {
        Navigator.pop(context);
        context.toast('Borrado de ${e.mealName}');
      }
    } catch (err) {
      if (mounted) {
        setState(() => _deleting = false);
        context.toast(ApiException.from(err).message, error: true);
      }
    }
  }

  @override
  void dispose() {
    _grams.dispose();
    super.dispose();
  }

  double get _totalGrams => _portion != null ? _portion!.grams * _count : double.tryParse(_grams.text.replaceAll(',', '.')) ?? 0;

  Future<void> _save() async {
    final food = _food!;
    if (_totalGrams <= 0) return;
    setState(() => _busy = true);
    try {
      final e = widget.entry;
      final String date = e?.date ?? ref.read(todayProvider);
      if (e != null) {
        await ref.read(servicesProvider).food.updateLog(
              e.id,
              grams: _totalGrams == e.grams ? null : _totalGrams,
              mealName: _meal == e.mealName ? null : _meal,
            );
      } else {
        await ref.read(servicesProvider).food.log(date: date, mealName: _meal, foodId: food.id, grams: _totalGrams);
      }
      ref.invalidate(foodDayProvider(date));
      HapticFeedback.mediumImpact();
      if (mounted) {
        Navigator.pop(context);
        context.toast(e != null ? 'Corregido en $_meal' : 'Registrado en $_meal');
      }
      // Con éxito se queda "enviando" mientras la hoja baja (si no, el botón parpadea).
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        context.toast(ApiException.from(e).message, error: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final diet = ref.watch(planProvider).value?.diet;
    final food = _food;
    final g = context.grays;
    final mealPicker = <Widget>[
      Text('COMIDA', style: _label(g)),
      const SizedBox(height: 8),
      ChoiceRow<String>(
        options: {...mealNames(diet), _meal}.toList(),
        selected: _meal,
        label: (m) => m,
        onSelect: (m) => setState(() => _meal = m),
      ),
    ];
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              if (food != null && widget.entry == null)
                Padding(
                  padding: const EdgeInsets.only(right: 4),
                  child: RoundIconButton(
                    icon: Icons.arrow_back_rounded,
                    tooltip: 'Elegir otro alimento',
                    size: 36,
                    onTap: () => setState(() => _food = null),
                  ),
                ),
              Expanded(
                // Sin cruce: el título viejo se va antes de que entre el nuevo.
                child: PageTransitionSwitcher(
                  duration: const Duration(milliseconds: 340),
                  layoutBuilder: (entries) => Stack(alignment: Alignment.centerLeft, children: entries),
                  transitionBuilder: (child, a, b) => FadeThroughTransition(
                    animation: a,
                    secondaryAnimation: b,
                    fillColor: Colors.transparent,
                    child: child,
                  ),
                  child: Text(
                    food == null ? 'Agregar a $_meal' : food.name,
                    key: ValueKey(food?.id),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.5),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Expanded(
            // Eje compartido horizontal: la búsqueda sale hacia la izquierda antes de que entre la
            // cantidad (con un fundido cruzado se veían las dos encimadas).
            child: PageTransitionSwitcher(
              duration: const Duration(milliseconds: 420),
              reverse: food == null,
              transitionBuilder: (child, a, b) => SharedAxisTransition(
                animation: a,
                secondaryAnimation: b,
                transitionType: SharedAxisTransitionType.horizontal,
                fillColor: Colors.transparent,
                child: child,
              ),
              child: food == null
                  ? FoodSearch(
                      key: const ValueKey('search'),
                      onPick: (f) => setState(() {
                        FocusManager.instance.primaryFocus?.unfocus();
                        _food = f;
                        _portion = f.portions.firstOrNull;
                        _count = 1;
                      }),
                    )
                  : ListView(
                      key: ValueKey('amount-${food.id}'),
                      children: [
                        // Al corregir, lo primero es la cantidad; la comida rara vez cambia.
                        if (widget.entry == null) ...[...mealPicker, const SizedBox(height: 18)],
                        Text('¿CUÁNTO?', style: _label(g)),
                        const SizedBox(height: 8),
                        ChoiceRow<Portion?>(
                          options: [...food.portions, null],
                          selected: _portion,
                          label: (p) => p == null ? 'En gramos' : portionLabel(p),
                          onSelect: (p) => setState(() {
                            _touched = true;
                            _portion = p;
                          }),
                        ),
                        const SizedBox(height: 14),
                        if (_portion != null)
                          Row(
                            children: [
                              RoundIconButton(
                                icon: Icons.remove_rounded,
                                tooltip: 'Menos',
                                onTap: _count > 0.5
                                    ? () => setState(() {
                                          _touched = true;
                                          _count -= 0.5;
                                        })
                                    : null,
                              ),
                              Expanded(
                                child: Column(
                                  children: [
                                    RollingNumber(
                                      factorLabel(_count),
                                      fromZero: false,
                                      style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: -1),
                                    ),
                                    Muted('${_portion!.label} · ${decimal(_totalGrams)} g', size: 12, align: TextAlign.center),
                                  ],
                                ),
                              ),
                              RoundIconButton(
                                icon: Icons.add_rounded,
                                tooltip: 'Más',
                                onTap: () => setState(() {
                                  _touched = true;
                                  _count += 0.5;
                                }),
                              ),
                            ],
                          )
                        else
                          TextField(
                            key: const Key('food-grams'),
                            controller: _grams,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800),
                            decoration: InputDecoration(
                              suffixText: 'g',
                              filled: true,
                              fillColor: g.secondary,
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none),
                            ),
                            onChanged: (_) => setState(() => _touched = true),
                          ),
                        const SizedBox(height: 18),
                        _MacroPreview(macros: food.forGrams(_totalGrams)),
                        if (widget.entry != null) ...[const SizedBox(height: 18), ...mealPicker],
                      ],
                    ),
            ),
          ),
          if (food != null) ...[
            const SizedBox(height: 12),
            BrandButton(
              key: const Key('food-save'),
              icon: Icons.check_rounded,
              label: widget.entry == null ? 'Registrar en $_meal' : 'Guardar cambios',
              busy: _busy,
              onTap: _totalGrams <= 0 || _deleting ? null : _save,
            ),
            if (widget.entry != null) ...[
              const SizedBox(height: 8),
              BrandButton(
                key: const Key('food-delete'),
                icon: Icons.delete_outline_rounded,
                label: 'Borrar este registro',
                secondary: true,
                busy: _deleting,
                onTap: _busy ? null : _delete,
              ),
            ],
          ],
        ],
      ),
    );
  }

  static TextStyle _label(Grays g) => TextStyle(fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1.2, color: g.mutedForeground);
}

/// Lo que suma lo elegido; los números ruedan al cambiar la cantidad.
class _MacroPreview extends StatelessWidget {
  const _MacroPreview({required this.macros});
  final Macros macros;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    Widget cell(String v, String unit, String l) => Expanded(
      child: Column(
        children: [
          // «53.2 g» con la letra grande no cabe en un tercio de 360 dp: se achica antes que desbordarse.
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                RollingNumber(v, fromZero: false, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                Text(
                  unit,
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: g.mutedForeground),
                ),
              ],
            ),
          ),
          const SizedBox(height: 2),
          Muted(l, size: 11),
        ],
      ),
    );
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 8),
      decoration: BoxDecoration(
        color: b.soft.withValues(alpha: b.dark ? 0.5 : 0.7),
        borderRadius: BorderRadius.circular(22),
      ),
      child: Row(
        children: [
          Expanded(
            flex: 4,
            child: Column(
              children: [
                RollingNumber(
                  number(macros.kcal),
                  fromZero: false,
                  style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: -1, color: b.softForeground),
                ),
                Text(
                  'kcal',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: b.softForeground),
                ),
              ],
            ),
          ),
          Expanded(
            flex: 9,
            child: Row(
              children: [
                cell(decimal(macros.proteinG), ' g', 'Proteína'),
                cell(decimal(macros.carbsG), ' g', 'Carbos'),
                cell(decimal(macros.fatG), ' g', 'Grasas'),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// "Tu entrenador IA arma tu dieta con tu ficha": pide solo lo que falta (la dieta).
class _DirectNoDiet extends ConsumerStatefulWidget {
  const _DirectNoDiet();

  @override
  ConsumerState<_DirectNoDiet> createState() => _DirectNoDietState();
}

class _DirectNoDietState extends ConsumerState<_DirectNoDiet> {
  var _asking = false;

  @override
  Widget build(BuildContext context) => Surface(
    key: const Key('direct-no-diet'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Tu entrenador IA arma tu dieta con tu ficha.',
          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, height: 1.3),
        ),
        const SizedBox(height: 12),
        BrandButton(
          key: const Key('direct-make-diet'),
          label: 'Armar mi dieta',
          icon: Icons.auto_awesome_rounded,
          busy: _asking,
          onTap: _asking
              ? null
              : () async {
                  setState(() => _asking = true);
                  final r = await requestCoachPlan(context, ref);
                  if (!mounted) return;
                  setState(() => _asking = false);
                  if (r.open && context.mounted) unawaited(context.push('/entrenador'));
                },
        ),
      ],
    ),
  );
}
