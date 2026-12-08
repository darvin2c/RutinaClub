import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../models/diet.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../common.dart';
import '../shell.dart';

const defaultMeals = ['Desayuno', 'Media mañana', 'Almuerzo', 'Media tarde', 'Cena'];

/// Las comidas del plan, o las de siempre si no hay dieta.
List<String> mealNames(Diet? diet) =>
    diet == null || diet.meals.isEmpty ? defaultMeals : diet.meals.map((m) => m.name).toList();

/// La comida que toca a esta hora según el plan.
String mealForNow(Diet? diet, DateTime now) {
  final names = mealNames(diet);
  if (diet == null || diet.meals.isEmpty) {
    final h = now.hour;
    return h < 10 ? 'Desayuno' : h < 12 ? 'Media mañana' : h < 15 ? 'Almuerzo' : h < 18 ? 'Media tarde' : 'Cena';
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

class FoodTab extends ConsumerWidget {
  const FoodTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final today = ref.watch(todayProvider);
    final plan = ref.watch(planProvider);
    final day = ref.watch(foodDayProvider(today));
    final groups = ref.watch(exchangeGroupsProvider).value ?? const {};
    final diet = plan.value?.diet;
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(foodDayProvider(today));
        ref.invalidate(planProvider);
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
                const Text('Comer', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.4)),
                if (diet != null) Muted(diet.name),
                const SizedBox(height: 12),
                AsyncBody<FoodDay>(
                  value: day,
                  onRetry: () => ref.invalidate(foodDayProvider(today)),
                  builder: (d) => _Totals(day: d, diet: diet),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        key: const Key('food-photo'),
                        onPressed: () => context.push('/comer/foto'),
                        icon: const Icon(Icons.photo_camera_outlined),
                        label: const Text('Foto del plato'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        key: const Key('food-add'),
                        onPressed: () => showAddFood(context, ref, meal: mealForNow(diet, DateTime.now())),
                        icon: const Icon(Icons.add_rounded),
                        label: const Text('Agregar'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                if (diet?.notes != null && diet!.notes!.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Notice(kind: NoticeKind.brand, icon: Icons.sticky_note_2_outlined, text: diet.notes!),
                ],
                for (final meal in mealNames(diet))
                  _MealSection(
                    name: meal,
                    planned: diet?.meals.where((m) => m.name == meal).firstOrNull,
                    groups: groups,
                    entries: day.value?.entries.where((e) => e.mealName == meal).toList() ?? const [],
                  ),
                // Lo registrado en comidas que no están en el plan.
                ...() {
                  final known = mealNames(diet).toSet();
                  final others = (day.value?.entries ?? const <FoodLog>[]).where((e) => !known.contains(e.mealName)).toList();
                  final names = others.map((e) => e.mealName).toSet();
                  return [
                    for (final n in names)
                      _MealSection(name: n, groups: groups, entries: others.where((e) => e.mealName == n).toList()),
                  ];
                }(),
                const SizedBox(height: 12),
                const Muted('Fuente: INS/CENAN, Tablas Peruanas de Composición de Alimentos 2023', size: 11),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Totals extends StatelessWidget {
  const _Totals({required this.day, required this.diet});
  final FoodDay day;
  final Diet? diet;

  @override
  Widget build(BuildContext context) {
    final targets = day.targets ?? diet?.targets;
    return Panel(
      radius: 24,
      child: Row(
        children: [
          CalorieRing(value: day.totals.kcal, target: targets?.kcal),
          const SizedBox(width: 16),
          Expanded(
            child: Column(
              children: [
                MacroBar(label: 'Proteína', value: day.totals.proteinG, target: targets?.proteinG, strong: true),
                const SizedBox(height: 6),
                MacroBar(label: 'Carbohidratos', value: day.totals.carbsG, target: targets?.carbsG),
                const SizedBox(height: 6),
                MacroBar(label: 'Grasas', value: day.totals.fatG, target: targets?.fatG),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _MealSection extends ConsumerWidget {
  const _MealSection({required this.name, this.planned, required this.groups, required this.entries});
  final String name;
  final Meal? planned;
  final Map<String, String> groups;
  final List<FoodLog> entries;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final kcal = entries.fold<double>(0, (s, e) => s + e.macros.kcal);
    final exchanges = planned?.exchanges.entries.where((e) => e.value > 0).toList() ?? const [];
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Panel(
        padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                        if (planned != null && planned!.time.isNotEmpty)
                          TextSpan(text: '  ${planned!.time}', style: TextStyle(fontSize: 12, color: context.grays.mutedForeground)),
                      ],
                    ),
                  ),
                ),
                if (entries.isNotEmpty) Muted('${number(kcal)} kcal', size: 12),
                IconButton(
                  tooltip: 'Agregar a $name',
                  onPressed: () => showAddFood(context, ref, meal: name),
                  icon: const Icon(Icons.add_circle_outline_rounded),
                ),
              ],
            ),
            if (exchanges.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(right: 8, bottom: 6),
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final e in exchanges)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(color: context.grays.secondary, borderRadius: BorderRadius.circular(10)),
                        child: Text(
                          '${factorLabel(e.value)} ${(groups[e.key] ?? e.key).toLowerCase()}',
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                        ),
                      ),
                  ],
                ),
              ),
            if ((planned?.exampleMenu ?? '').isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(right: 8, bottom: 6),
                child: Muted('Ejemplo: ${planned!.exampleMenu!}', size: 12),
              ),
            for (final e in entries)
              Dismissible(
                key: ValueKey(e.id),
                direction: DismissDirection.endToStart,
                background: Container(
                  alignment: Alignment.centerRight,
                  padding: const EdgeInsets.only(right: 16),
                  color: Theme.of(context).colorScheme.errorContainer,
                  child: Icon(Icons.delete_outline_rounded, color: Theme.of(context).colorScheme.error),
                ),
                confirmDismiss: (_) async {
                  try {
                    await ref.read(servicesProvider).food.deleteLog(e.id);
                    ref.invalidate(foodDayProvider(e.date));
                    return true;
                  } catch (err) {
                    if (context.mounted) context.toast(ApiException.from(err).message);
                    return false;
                  }
                },
                child: ListTile(
                  dense: true,
                  contentPadding: const EdgeInsets.only(right: 8),
                  leading: Icon(e.source == 'photo' ? Icons.photo_camera_outlined : Icons.edit_note_rounded, size: 20),
                  title: Text(e.foodName, style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text('${decimal(e.grams)} g · P ${decimal(e.macros.proteinG)} · C ${decimal(e.macros.carbsG)} · G ${decimal(e.macros.fatG)}'),
                  trailing: Text('${number(e.macros.kcal)} kcal', style: const TextStyle(fontWeight: FontWeight.w600)),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Registro manual: buscar alimento → gramos o porción → comida.
Future<void> showAddFood(BuildContext context, WidgetRef ref, {required String meal}) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
        child: SizedBox(height: MediaQuery.sizeOf(context).height * 0.85, child: AddFoodSheet(meal: meal)),
      ),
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
  String? _error;
  int _seq = 0;

  Future<void> _search(String q) async {
    final seq = ++_seq;
    if (q.trim().length < 2) {
      setState(() => _results = const []);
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
      if (seq == _seq && mounted) setState(() => _results = r);
    } catch (e) {
      if (seq == _seq && mounted) setState(() => _error = ApiException.from(e).message);
    } finally {
      if (seq == _seq && mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
        children: [
          TextField(
            key: const Key('food-search'),
            controller: _q,
            autofocus: widget.autofocus,
            decoration: InputDecoration(
              hintText: 'Busca: arroz, lomo saltado, plátano…',
              prefixIcon: const Icon(Icons.search_rounded),
              suffixIcon: _busy ? const Padding(padding: EdgeInsets.all(14), child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))) : null,
            ),
            onChanged: _search,
          ),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Notice(text: _error!, kind: NoticeKind.danger)),
          Expanded(
            child: ListView.builder(
              itemCount: _results.length,
              itemBuilder: (context, i) {
                final f = _results[i];
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(f.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text('${number(f.per100g.kcal)} kcal por 100 g${f.isDish ? ' · plato' : ''}'),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: () => widget.onPick(f),
                );
              },
            ),
          ),
        ],
      );
}

class AddFoodSheet extends ConsumerStatefulWidget {
  const AddFoodSheet({super.key, required this.meal});
  final String meal;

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

  double get _totalGrams => _portion != null ? _portion!.grams * _count : double.tryParse(_grams.text.replaceAll(',', '.')) ?? 0;

  Future<void> _save() async {
    final food = _food!;
    if (_totalGrams <= 0) return;
    setState(() => _busy = true);
    try {
      final date = ref.read(todayProvider);
      await ref.read(servicesProvider).food.log(date: date, mealName: _meal, foodId: food.id, grams: _totalGrams);
      ref.invalidate(foodDayProvider(date));
      if (mounted) {
        Navigator.pop(context);
        context.toast('Registrado en $_meal');
      }
    } catch (e) {
      if (mounted) context.toast(ApiException.from(e).message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final diet = ref.watch(planProvider).value?.diet;
    final food = _food;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(food == null ? 'Agregar comida' : food.name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          if (food == null)
            Expanded(child: FoodSearch(onPick: (f) => setState(() {
                  _food = f;
                  _portion = f.portions.firstOrNull;
                })))
          else
            Expanded(
              child: ListView(
                children: [
                  const Muted('Comida'),
                  const SizedBox(height: 6),
                  ChoiceRow<String>(
                    options: {...mealNames(diet), _meal}.toList(),
                    selected: _meal,
                    label: (m) => m,
                    onSelect: (m) => setState(() => _meal = m),
                  ),
                  const SizedBox(height: 16),
                  const Muted('¿Cuánto?'),
                  const SizedBox(height: 6),
                  ChoiceRow<Portion?>(
                    options: [...food.portions, null],
                    selected: _portion,
                    label: (p) => p == null ? 'En gramos' : '${p.label} (${decimal(p.grams)} g)',
                    onSelect: (p) => setState(() => _portion = p),
                  ),
                  const SizedBox(height: 12),
                  if (_portion != null)
                    Row(
                      children: [
                        IconButton.outlined(
                          tooltip: 'Menos',
                          onPressed: _count > 0.5 ? () => setState(() => _count -= 0.5) : null,
                          icon: const Icon(Icons.remove_rounded),
                        ),
                        Expanded(
                          child: Text(
                            '${factorLabel(_count)} × ${_portion!.label}',
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                          ),
                        ),
                        IconButton.outlined(
                          tooltip: 'Más',
                          onPressed: () => setState(() => _count += 0.5),
                          icon: const Icon(Icons.add_rounded),
                        ),
                      ],
                    )
                  else
                    TextField(
                      key: const Key('food-grams'),
                      controller: _grams,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
                      decoration: const InputDecoration(labelText: 'Gramos', suffixText: 'g'),
                      onChanged: (_) => setState(() {}),
                    ),
                  const SizedBox(height: 16),
                  _MacroPreview(macros: food.forGrams(_totalGrams), grams: _totalGrams),
                  const SizedBox(height: 8),
                  TextButton(onPressed: () => setState(() => _food = null), child: const Text('Elegir otro alimento')),
                ],
              ),
            ),
          if (food != null)
            FilledButton(
              key: const Key('food-save'),
              onPressed: _busy || _totalGrams <= 0 ? null : _save,
              child: Text('Registrar en $_meal'),
            ),
        ],
      ),
    );
  }
}

class _MacroPreview extends StatelessWidget {
  const _MacroPreview({required this.macros, required this.grams});
  final Macros macros;
  final double grams;

  @override
  Widget build(BuildContext context) {
    Widget cell(String v, String l) => Expanded(
          child: Column(children: [Text(v, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)), Muted(l, size: 12)]),
        );
    return Panel(
      child: Row(
        children: [
          cell(number(macros.kcal), 'kcal'),
          cell('${decimal(macros.proteinG)} g', 'Proteína'),
          cell('${decimal(macros.carbsG)} g', 'Carbos'),
          cell('${decimal(macros.fatG)} g', 'Grasas'),
        ],
      ),
    );
  }
}
