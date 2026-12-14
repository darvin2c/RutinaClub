import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart' show decimal;
import '../../core/theme/app_theme.dart';
import '../../models/diet.dart';
import '../../models/org.dart';
import '../../models/training.dart';
import '../../pro/ai_thread.dart' show dietItemFromJson, equipmentLabel, muscleLabel;
import '../../pro/library.dart';
import '../../pro/models.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart' show sheetPadding, showConfirmSheet, showGlassSheet;
import '../fx/kit.dart';
import '../workout/exercise_sheet.dart' show showLibraryExerciseSheet;
import 'pro_common.dart';
import 'thread_screen.dart' show editPlanPath, useTemplate;

final proLibraryProvider = FutureProvider<List<LibraryItem>>((ref) {
  ref.watch(activeOrgIdProvider);
  return ref.read(servicesProvider).pro.library();
});

final proTemplatesProvider = FutureProvider<List<LibraryTemplate>>((ref) {
  ref.watch(activeOrgIdProvider);
  return ref.read(servicesProvider).pro.templates();
});

/// Sin tildes ni mayúsculas, para buscar como escribe la gente.
String _plain(String s) {
  const from = 'áàäâéèëêíìïîóòöôúùüûñ';
  const to = 'aaaaeeeeiiiioooouuuun';
  final b = StringBuffer();
  for (final ch in s.toLowerCase().split('')) {
    final i = from.indexOf(ch);
    b.write(i >= 0 ? to[i] : ch);
  }
  return b.toString();
}

enum LibrarySection { exercises, foods, templates }

const _sectionLabels = {
  LibrarySection.exercises: 'Ejercicios',
  LibrarySection.foods: 'Alimentos',
  LibrarySection.templates: 'Plantillas',
};

const _sectionSubtitles = {
  LibrarySection.exercises: 'Ejercicios con su técnica, para tus rutinas.',
  LibrarySection.foods: 'Las Tablas Peruanas y tus recetas. Calorías por 100 g; toca uno para ver sus porciones.',
  LibrarySection.templates: 'Tus rutinas y dietas base, para no empezar de cero.',
};

/// Biblioteca: ejercicios, alimentos (Tablas Peruanas) y las plantillas del espacio.
class ProLibraryScreen extends ConsumerStatefulWidget {
  const ProLibraryScreen({super.key, this.section, this.ask});

  /// La sección con que se abre (`?seccion=plantillas`, al guardar una plantilla).
  final LibrarySection? section;

  /// Cada vez que se pide [section] (`&v=`): con la biblioteca ya abierta en otra sección, vuelve a ella.
  final String? ask;

  @override
  ConsumerState<ProLibraryScreen> createState() => _ProLibraryScreenState();
}

class _ProLibraryScreenState extends ConsumerState<ProLibraryScreen> {
  late var _section = widget.section ?? LibrarySection.exercises;

  @override
  void didUpdateWidget(ProLibraryScreen old) {
    super.didUpdateWidget(old);
    final s = widget.section;
    if (s != null && (s != old.section || widget.ask != old.ask)) WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? _select(s) : null);
  }

  String _q = '';
  final _search = TextEditingController();
  final _scroll = ScrollController();

  // Alimentos: se buscan en la API (son más de mil), de a una página.
  Timer? _debounce;
  List<Food>? _foods;
  String? _cursor;
  bool _loadingFoods = false;
  bool _foodsFailed = false;
  int _foodsQuery = 0;

  /// Lo que se buscó para la lista de alimentos que hay en pantalla.
  String? _foodsFor;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _select(LibrarySection s) {
    if (s == _section) return;
    _debounce?.cancel();
    setState(() {
      _section = s;
      _q = '';
      _search.clear();
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
    // El buscador vuelve vacío: si la lista era de otra búsqueda, se trae de nuevo.
    if (s == LibrarySection.foods && (_foods == null || _foodsFor != '')) _loadFoods(reset: true);
  }

  void _onSearch(String v) {
    setState(() => _q = v.trim());
    if (_section != LibrarySection.foods) return;
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () => _loadFoods(reset: true));
  }

  Future<void> _loadFoods({required bool reset}) async {
    final ticket = ++_foodsQuery;
    setState(() {
      _loadingFoods = true;
      _foodsFailed = false;
      if (reset) {
        _foods = null;
        _cursor = null;
      }
    });
    try {
      final page = await ref.read(servicesProvider).pro.foods(_q, cursor: reset ? null : _cursor);
      if (!mounted || ticket != _foodsQuery) return; // llegó tarde: ya se buscó otra cosa
      setState(() {
        _foods = [...?(reset ? null : _foods), ...page.items];
        _foodsFor = _q;
        _cursor = page.nextCursor;
        _loadingFoods = false;
      });
    } catch (_) {
      if (!mounted || ticket != _foodsQuery) return;
      setState(() {
        _loadingFoods = false;
        _foodsFailed = true;
      });
    }
  }

  Future<void> _refresh() async {
    switch (_section) {
      case LibrarySection.exercises:
        ref.invalidate(proLibraryProvider);
        await ref.read(proLibraryProvider.future).catchError((_) => <LibraryItem>[]);
      case LibrarySection.foods:
        await _loadFoods(reset: true);
      case LibrarySection.templates:
        ref.invalidate(proTemplatesProvider);
        await ref.read(proTemplatesProvider.future).catchError((_) => <LibraryTemplate>[]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    // La cabecera (título, secciones y buscador) queda fija; solo bajan los resultados.
    return BrandBackdrop(
      child: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 18, 16, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(4, 0, 4, 6),
                    child: Semantics(header: true, child: Text('Biblioteca', style: RcFont.title(32, color: g.foreground))),
                  ),
                  const SizedBox(height: 6),
                  // Las tres siempre enteras: si no entran (360 dp con letra grande), la fila se achica
                  // pareja, sin cortar «Ejercicios» ni dejar una pestaña más chica que otra.
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Row(
                      key: const Key('library-sections'),
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        for (final (i, sec) in LibrarySection.values.indexed)
                          Padding(
                            padding: EdgeInsets.only(left: i == 0 ? 0 : 8),
                            child: Pill(label: _sectionLabels[sec]!, selected: sec == _section, onTap: () => _select(sec)),
                          ),
                      ],
                    ),
                  ),
                  if (_section != LibrarySection.templates) ...[
                    const SizedBox(height: 12),
                    TextField(
                      key: const Key('library-search'),
                      controller: _search,
                      onChanged: _onSearch,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        hintText: _section == LibrarySection.foods ? 'Buscar alimento o plato' : 'Buscar ejercicio o músculo',
                        prefixIcon: const Icon(Icons.search_rounded),
                        filled: true,
                        fillColor: g.card,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide(color: g.border)),
                      ),
                    ),
                  ],
                  const SizedBox(height: 6),
                ],
              ),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: _refresh,
                child: ListView(
                  key: const Key('pro-library'),
                  // Cada sección arranca arriba.
                  controller: _scroll,
                  // Para recargar deslizando aunque la lista sea corta (vacía o con error).
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: EdgeInsets.fromLTRB(16, 8, 16, MediaQuery.paddingOf(context).bottom + 96),
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(4, 0, 4, 12),
                      child: Muted(_sectionSubtitles[_section]!, size: 14),
                    ),
                    ...switch (_section) {
                      LibrarySection.exercises => [_exercises(context)],
                      LibrarySection.foods => _foodsList(context),
                      LibrarySection.templates => _templates(context),
                    },
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _exercises(BuildContext context) {
    final g = context.grays;
    final q = _plain(_q);
    return _async(ref.watch(proLibraryProvider), (items) {
      final shown = items.where((i) => q.isEmpty || _plain('${i.name} ${i.detail}').contains(q)).toList();
      if (shown.isEmpty) return const _Empty('Nada con ese nombre.');
      return _Group([
        for (final i in shown)
          ListTile(
            key: Key('library-${i.name}'),
            leading: _IconBox(icon: Icons.fitness_center_rounded, color: g.secondary, fg: g.foreground),
            title: Text(i.name, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(i.detail),
            trailing: i.exercise == null ? null : Icon(Icons.chevron_right_rounded, color: g.mutedForeground),
            onTap: i.exercise == null ? null : () => showLibraryExerciseSheet(context, i.exercise!),
          ),
      ]);
    });
  }

  List<Widget> _foodsList(BuildContext context) {
    final foods = _foods;
    if (foods == null) {
      if (_foodsFailed) return [_RetryNotice(onRetry: () => _loadFoods(reset: true))];
      return [const _Loading()];
    }
    if (foods.isEmpty) {
      return [_Empty(_q.isEmpty ? 'Todavía no hay alimentos.' : 'No encontramos «$_q» en la tabla ni en tus recetas.')];
    }
    return [
      _Group([for (final f in foods) _FoodTile(food: f)]),
      if (_foodsFailed)
        _RetryNotice(onRetry: () => _loadFoods(reset: false))
      else if (_loadingFoods)
        const _Loading()
      else if (_cursor != null)
        Padding(
          padding: const EdgeInsets.only(top: 14),
          child: BrandButton(
            key: const Key('foods-more'),
            label: 'Ver más alimentos',
            secondary: true,
            onTap: () => _loadFoods(reset: false),
          ),
        ),
      const Padding(
        padding: EdgeInsets.fromLTRB(6, 16, 6, 0),
        child: Muted(
          'Los macros salen de la tabla (INS/CENAN), no de la IA. Las porciones son las de la tabla.',
          size: 13,
          align: TextAlign.center,
        ),
      ),
    ];
  }

  List<Widget> _templates(BuildContext context) {
    final list = ref.watch(proTemplatesProvider);
    return [
      _async(list, (items) {
        if (items.isEmpty) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const _Empty(
                'Aún no tienes plantillas. Pídele una rutina a la IA sin cliente y úsala con quien quieras: '
                'al usarla, cambia lo que no le sirva según su ficha.',
              ),
              BrandButton(
                key: const Key('template-new'),
                label: 'Crear una con la IA',
                icon: Icons.auto_awesome_rounded,
                onTap: () => context.push('/pro/hilo?nueva=plantilla'),
              ),
            ],
          );
        }
        final routines = [for (final t in items) if (t.kind == TemplateKind.routine) t]..sort((a, b) => a.name.compareTo(b.name));
        final diets = [for (final t in items) if (t.kind == TemplateKind.diet) t]..sort((a, b) => a.name.compareTo(b.name));
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (routines.isNotEmpty) ...[
              SectionLabel('Rutinas', trailing: '${routines.length}'),
              _Group([for (final t in routines) _TemplateTile(template: t)]),
            ],
            if (diets.isNotEmpty) ...[
              SectionLabel('Dietas', trailing: '${diets.length}'),
              _Group([for (final t in diets) _TemplateTile(template: t)]),
            ],
          ],
        );
      }),
    ];
  }
}

Widget _async<T>(AsyncValue<T> v, Widget Function(T) data) => switch (v) {
  AsyncData(:final value) => data(value),
  AsyncError() => const Notice(icon: Icons.cloud_off_rounded, text: 'No pudimos cargar esto. Desliza hacia abajo para reintentar.'),
  _ => const _Loading(),
};

class _Loading extends StatelessWidget {
  const _Loading();

  @override
  Widget build(BuildContext context) =>
      const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()));
}

class _Empty extends StatelessWidget {
  const _Empty(this.text);
  final String text;

  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsets.all(24), child: Muted(text, align: TextAlign.center));
}

class _RetryNotice extends StatelessWidget {
  const _RetryNotice({required this.onRetry});
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Notice(icon: Icons.cloud_off_rounded, text: 'No pudimos traer los alimentos.'),
        const SizedBox(height: 10),
        BrandButton(key: const Key('foods-retry'), label: 'Reintentar', secondary: true, onTap: onRetry),
      ],
    ),
  );
}

class _Group extends StatelessWidget {
  const _Group(this.tiles);
  final List<Widget> tiles;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    // Su propio Material: el toque de cada fila se pinta sobre la tarjeta, no debajo.
    return Surface(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Material(
        type: MaterialType.transparency,
        child: Column(
          children: [
            for (var i = 0; i < tiles.length; i++) ...[
              if (i > 0) Divider(height: 1, indent: 70, color: g.border.withValues(alpha: 0.7)),
              tiles[i],
            ],
          ],
        ),
      ),
    );
  }
}

class _IconBox extends StatelessWidget {
  const _IconBox({required this.icon, required this.color, required this.fg});
  final IconData icon;
  final Color color;
  final Color fg;

  @override
  Widget build(BuildContext context) => Container(
    width: 40,
    height: 40,
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(12)),
    child: Icon(icon, size: 20, color: fg),
  );
}

class _FoodTile extends StatelessWidget {
  const _FoodTile({required this.food});
  final Food food;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final m = food.per100g;
    final kind = [if (food.isDish) 'Plato', foodGroupLabel(food.group)].join(' · ');
    return ListTile(
      key: Key('food-${food.id}'),
      onTap: () => context.push('/pro/biblioteca/alimento', extra: food),
      leading: _IconBox(icon: food.isDish ? Icons.restaurant_rounded : Icons.eco_rounded, color: g.secondary, fg: g.foreground),
      title: Text(food.name, style: const TextStyle(fontWeight: FontWeight.w700)),
      subtitle: Text('$kind · ${m.kcal.round()}\u00A0kcal'),
      trailing: Icon(Icons.chevron_right_rounded, color: g.mutedForeground),
    );
  }
}

class _TemplateTile extends StatelessWidget {
  const _TemplateTile({required this.template});
  final LibraryTemplate template;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final routine = template.kind == TemplateKind.routine;
    return ListTile(
      key: Key('template-${template.id}'),
      onTap: () => context.push('/pro/biblioteca/plantilla/${template.id}'),
      leading: _IconBox(
        icon: routine ? Icons.fitness_center_rounded : Icons.restaurant_rounded,
        color: b.fill.withValues(alpha: b.dark ? 0.22 : 0.12),
        fg: b.dark ? g.foreground : b.fill,
      ),
      title: Text(template.name, style: const TextStyle(fontWeight: FontWeight.w700)),
      subtitle: Text(template.detail),
      trailing: Icon(Icons.chevron_right_rounded, color: g.mutedForeground),
    );
  }
}

// ─── Un alimento: sus macros por porción ────────────────────────────────────────────────────────

/// Un alimento de la tabla: elige la porción y ve sus calorías y macros (gramos/100 × por 100 g).
class FoodScreen extends StatefulWidget {
  const FoodScreen({super.key, required this.food});
  final Food food;

  @override
  State<FoodScreen> createState() => _FoodScreenState();
}

class _FoodScreenState extends State<FoodScreen> {
  late final List<Portion> _options = [
    ...widget.food.portions.where((p) => p.grams > 0),
    if (!widget.food.portions.any((p) => p.grams == 100)) const Portion(label: '100 g', grams: 100),
  ];
  late Portion _portion = _options.first;

  static String _portionLabel(Portion p) => p.label == '100 g' ? p.label : '${p.label} (${decimal(p.grams)} g)';

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final f = widget.food;
    final m = f.forGrams(_portion.grams);
    final kind = [if (f.isDish) 'Plato', foodGroupLabel(f.group)].join(' · ');
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: const ProAppBar(title: 'Alimento'),
      body: ListView(
        key: const Key('food-detail'),
        padding: const EdgeInsets.fromLTRB(18, 20, 18, 32),
        children: [
          Semantics(header: true, child: Text(f.name, style: RcFont.title(28, color: g.foreground))),
          const SizedBox(height: 6),
          Muted(kind, size: 15),
          const SectionLabel('Porción'),
          PillChoice<Portion>(
            key: const Key('food-portions'),
            options: _options,
            selected: _portion,
            label: _portionLabel,
            onSelect: (p) => setState(() => _portion = p),
          ),
          const SizedBox(height: 18),
          Surface(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                MergeSemantics(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${m.kcal.round()} kcal',
                        key: const Key('food-kcal'),
                        style: RcFont.title(40, color: g.foreground),
                      ),
                      Muted('en ${_portionLabel(_portion)}', size: 14),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                _MacroSplit(m: m),
                const SizedBox(height: 14),
                _MacroRow(label: 'Proteína', grams: m.proteinG, color: _proteinColor(b)),
                _MacroRow(label: 'Carbohidratos', grams: m.carbsG, color: _carbsColor(b)),
                _MacroRow(label: 'Grasa', grams: m.fatG, color: _fatColor(b)),
              ],
            ),
          ),
          const SectionLabel('Por 100 g'),
          Surface(
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
            child: Column(
              children: [
                _Line('Calorías', '${f.per100g.kcal.round()} kcal'),
                _Line('Proteína', '${decimal(f.per100g.proteinG)} g'),
                _Line('Carbohidratos', '${decimal(f.per100g.carbsG)} g'),
                _Line('Grasa', '${decimal(f.per100g.fatG)} g'),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Muted(
            f.source.isEmpty ? 'De tus recetas.' : 'Fuente: ${f.source}. Los números salen de la tabla, no de la IA.',
            size: 13,
          ),
        ],
      ),
    );
  }
}

// Tres tonos de la marca, planos: la proteína en el naranja, el resto en sus grises.
Color _proteinColor(BrandColors b) => b.fill;
Color _carbsColor(BrandColors b) => b.fill.withValues(alpha: 0.45);
Color _fatColor(BrandColors b) => b.grays.mutedForeground;

/// De dónde vienen las calorías: proteína y carbohidratos a 4 kcal/g, grasa a 9.
class _MacroSplit extends StatelessWidget {
  const _MacroSplit({required this.m});
  final Macros m;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final parts = [(m.proteinG * 4, _proteinColor(b)), (m.carbsG * 4, _carbsColor(b)), (m.fatG * 9, _fatColor(b))];
    final total = parts.fold<double>(0, (s, p) => s + p.$1);
    if (total <= 0) return const SizedBox.shrink();
    return ExcludeSemantics(
      child: ClipRRect(
        borderRadius: BorderRadius.circular(6),
        child: SizedBox(
          height: 12,
          child: Row(
            children: [
              for (final (kcal, color) in parts)
                if (kcal > 0) Expanded(flex: (kcal / total * 1000).round().clamp(1, 1000), child: SizedBox.expand(child: ColoredBox(color: color))),
            ],
          ),
        ),
      ),
    );
  }
}

class _MacroRow extends StatelessWidget {
  const _MacroRow({required this.label, required this.grams, required this.color});
  final String label;
  final double grams;
  final Color color;

  @override
  Widget build(BuildContext context) => MergeSemantics(
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Container(width: 10, height: 10, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3))),
          const SizedBox(width: 10),
          Expanded(child: Text(label, style: const TextStyle(fontSize: 15.5))),
          Text('${decimal(grams)} g', style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
        ],
      ),
    ),
  );
}

class _Line extends StatelessWidget {
  const _Line(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => MergeSemantics(
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Expanded(child: Muted(label, size: 15)),
          Text(value, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
        ],
      ),
    ),
  );
}

// ─── Una plantilla ──────────────────────────────────────────────────────────────────────────────

/// Una plantilla: la rutina día por día o la dieta comida por comida. Una rutina se puede usar como
/// base en Crear con IA (el hilo arranca desde ella: `fromTemplateId`).
class TemplateScreen extends ConsumerWidget {
  const TemplateScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = context.grays;
    final list = ref.watch(proTemplatesProvider);
    final t = list.value?.where((t) => t.id == id).firstOrNull;
    // Las rutinas son del equipo de entrenamiento: el nutricionista solo las ve (la API se lo niega igual).
    final role = ref.watch(activeMembershipProvider)?.role;
    final canEdit = t != null && !(t.kind == TemplateKind.routine && role == Role.nutritionist);
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: ProAppBar(
        title: t == null ? 'Plantilla' : (t.kind == TemplateKind.routine ? 'Rutina base' : 'Dieta base'),
        actions: canEdit ? [_TemplateMenu(template: t), const SizedBox(width: 6)] : null,
      ),
      body: switch (list) {
        AsyncData() when t == null => const _Empty('Esta plantilla ya no está.'),
        AsyncData() => ListView(
          key: const Key('template-detail'),
          padding: const EdgeInsets.fromLTRB(18, 20, 18, 32),
          children: [
            Semantics(header: true, child: Text(t!.name, style: RcFont.title(28, color: g.foreground))),
            const SizedBox(height: 6),
            Muted(t.detail, size: 15),
            if (t.routine case final r?) ..._routine(context, r),
            if (t.diet case final d?) ..._diet(context, d),
          ],
        ),
        AsyncError() => const Padding(
          padding: EdgeInsets.all(18),
          child: Notice(icon: Icons.cloud_off_rounded, text: 'No pudimos cargar la plantilla.'),
        ),
        _ => const _Loading(),
      },
      // Una dieta solo con menú de ejemplo no se puede llevar a la meta de nadie: sin alimentos de la tabla.
      bottomNavigationBar: t != null && (t.kind == TemplateKind.routine || t.diet?.byFood == true)
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(18, 8, 18, 14),
                child: BrandButton(
                  key: const Key('template-use'),
                  label: 'Usar como base en Crear con IA',
                  icon: Icons.auto_awesome_rounded,
                  onTap: () => useTemplate(context, t.id, t.kind == TemplateKind.diet ? DraftKind.diet : DraftKind.routine, t.name),
                ),
              ),
            )
          : null,
    );
  }

  List<Widget> _routine(BuildContext context, Routine r) => [
    if ((r.description ?? '').trim().isNotEmpty) ...[const SizedBox(height: 14), Text(r.description!.trim(), style: const TextStyle(fontSize: 15.5, height: 1.4))],
    for (final d in r.days) ...[
      SectionLabel(d.name, trailing: '~${d.estimatedMinutes} min'),
      Surface(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (i, e) in [...d.exercises, ...d.paused].indexed) ...[
              if (i > 0) Divider(height: 1, indent: 18, color: context.grays.border.withValues(alpha: 0.7)),
              _ExerciseLine(e: e),
            ],
          ],
        ),
      ),
    ],
  ];

  List<Widget> _diet(BuildContext context, Diet d) => [
    const SectionLabel('Metas del día'),
    Surface(
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
      child: Column(
        children: [
          _Line('Calorías', '${d.kcalTarget.round()} kcal'),
          _Line('Proteína', '${decimal(d.proteinG)} g'),
          _Line('Carbohidratos', '${decimal(d.carbsG)} g'),
          _Line('Grasa', '${decimal(d.fatG)} g'),
        ],
      ),
    ),
    if ((d.notes ?? '').trim().isNotEmpty) ...[const SizedBox(height: 14), Muted(d.notes!.trim(), size: 15)],
    const SectionLabel('Comidas'),
    Surface(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, m) in d.meals.indexed) ...[
            if (i > 0) Divider(height: 1, indent: 18, color: context.grays.border.withValues(alpha: 0.7)),
            MergeSemantics(
              child: ListTile(
                title: Text(m.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: m.items.isNotEmpty
                    ? Text([for (final i in m.items.map(dietItemFromJson)) // La porción no se parte entre líneas («1/2 taza»).
                        '${i.name} · ${i.amount.replaceAll(' ', '\u00a0')}'].join('\n'), style: const TextStyle(height: 1.45))
                    : (m.exampleMenu ?? '').isEmpty
                    ? null
                    : Text(m.exampleMenu!),
                trailing: m.time.isEmpty ? null : Text(m.time, style: const TextStyle(fontWeight: FontWeight.w600)),
              ),
            ),
          ],
        ],
      ),
    ),
  ];
}

// ─── Renombrar, duplicar y borrar una plantilla (a mano, sin la IA) ─────────────────────────────

enum _TemplateAction { edit, rename, duplicate, delete }

class _TemplateMenu extends ConsumerStatefulWidget {
  const _TemplateMenu({required this.template});
  final LibraryTemplate template;

  @override
  ConsumerState<_TemplateMenu> createState() => _TemplateMenuState();
}

class _TemplateMenuState extends ConsumerState<_TemplateMenu> {
  bool _busy = false;

  LibraryTemplate get _t => widget.template;
  String get _what => _t.kind == TemplateKind.routine ? 'rutina' : 'dieta';

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _busy = true);
    try {
      await action();
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _refresh() async {
    ref.invalidate(proTemplatesProvider);
    await ref.read(proTemplatesProvider.future).catchError((_) => <LibraryTemplate>[]);
  }

  Future<void> _rename() async {
    final name = await showGlassSheet<String>(context, builder: (_) => _RenameSheet(name: _t.name));
    if (name == null || name == _t.name || !mounted) return;
    await _run(() async {
      await ref.read(servicesProvider).pro.renameTemplate(_t, name);
      await _refresh();
      if (!mounted) return;
      HapticFeedback.lightImpact();
      showToast(context, 'Listo: ahora se llama «$name».');
    });
  }

  /// Una rutina, o una dieta por alimentos de la tabla: se edita a mano en la mesa de trabajo, como un plan.
  bool get _editable => _t.kind == TemplateKind.routine || _t.diet?.byFood == true;

  Future<void> _edit() => _run(() async {
    final kind = _t.kind == TemplateKind.diet ? DraftKind.diet : DraftKind.routine;
    final id = await ref.read(servicesProvider).ai.editTemplate(_t.id, kind, name: _t.name);
    if (!mounted) return;
    await context.push(editPlanPath(id));
    // Al volver: lo guardado ya está en la plantilla.
    if (mounted) await _refresh();
  });

  Future<void> _duplicate() => _run(() async {
    final copy = await ref.read(servicesProvider).pro.duplicateTemplate(_t);
    await _refresh();
    if (!mounted) return;
    HapticFeedback.lightImpact();
    showToast(context, 'Copia lista: «${copy.name}».');
    // Se abre la copia, para cambiarle el nombre o usarla ahí mismo.
    context.pushReplacement('/pro/biblioteca/plantilla/${Uri.encodeComponent(copy.id)}');
  });

  Future<void> _delete() async {
    final ok = await showConfirmSheet(
      context,
      title: '¿Borrar «${_t.name}»?',
      message: 'Sale de tu biblioteca y no se puede recuperar. Los clientes que ya tienen un plan hecho con ella lo siguen '
          'teniendo igual.',
      confirm: 'Borrar',
      cancel: 'Cancelar',
      icon: Icons.delete_outline_rounded,
      danger: true,
    );
    if (!ok || !mounted) return;
    await _run(() async {
      await ref.read(servicesProvider).pro.deleteTemplate(_t);
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      showToast(context, 'Borraste la $_what «${_t.name}».');
      ref.invalidate(proTemplatesProvider);
      context.canPop() ? context.pop() : context.go('/pro/biblioteca');
    });
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    PopupMenuItem<_TemplateAction> item(_TemplateAction a, IconData icon, String label, {Color? color}) => PopupMenuItem(
      key: Key('template-${a.name}'),
      value: a,
      child: Row(
        children: [
          Icon(icon, size: 21, color: color ?? g.foreground),
          const SizedBox(width: 12),
          Flexible(child: Text(label, style: TextStyle(fontWeight: FontWeight.w600, color: color))),
        ],
      ),
    );
    return PopupMenuButton<_TemplateAction>(
      key: const Key('template-menu'),
      tooltip: 'Más opciones',
      enabled: !_busy,
      icon: _busy
          ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2.2))
          : const Icon(Icons.more_vert_rounded),
      position: PopupMenuPosition.under,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      color: g.card,
      onSelected: (a) => switch (a) {
        _TemplateAction.edit => _edit(),
        _TemplateAction.rename => _rename(),
        _TemplateAction.duplicate => _duplicate(),
        _TemplateAction.delete => _delete(),
      },
      itemBuilder: (_) => [
        if (_editable) item(_TemplateAction.edit, Icons.tune_rounded, 'Editar a mano'),
        item(_TemplateAction.rename, Icons.edit_outlined, 'Cambiar nombre'),
        item(_TemplateAction.duplicate, Icons.copy_rounded, 'Duplicar'),
        item(_TemplateAction.delete, Icons.delete_outline_rounded, 'Borrar', color: const Color(0xffdc2626)),
      ],
    );
  }
}

/// El nombre nuevo: de 1 a 120 caracteres (lo que acepta la API). Devuelve el nombre o nada.
class _RenameSheet extends StatefulWidget {
  const _RenameSheet({required this.name});
  final String name;

  @override
  State<_RenameSheet> createState() => _RenameSheetState();
}

class _RenameSheetState extends State<_RenameSheet> {
  late final _c = TextEditingController(text: widget.name);

  @override
  void initState() {
    super.initState();
    _c.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  String get _name => _c.text.trim();

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    OutlineInputBorder border(Color c, [double w = 1]) =>
        OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: c, width: w));
    final ok = _name.isNotEmpty && _name != widget.name;
    return SingleChildScrollView(
      key: const Key('template-rename-sheet'),
      padding: sheetPadding.copyWith(bottom: sheetPadding.bottom + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Cambiar nombre', style: RcFont.title(24, color: g.foreground)),
          const SizedBox(height: 6),
          const Muted('Así la encuentras en tu biblioteca. Tus clientes no ven el nombre de la plantilla.', size: 14.5),
          const SizedBox(height: 18),
          TextField(
            key: const Key('template-rename-field'),
            controller: _c,
            autofocus: true,
            maxLength: 120,
            textCapitalization: TextCapitalization.sentences,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => ok ? Navigator.of(context).pop(_name) : null,
            decoration: InputDecoration(
              counterText: '',
              filled: true,
              fillColor: g.card,
              border: border(g.border),
              enabledBorder: border(g.border),
              focusedBorder: border(context.brand.fill, 2),
            ),
          ),
          const SizedBox(height: 20),
          BrandButton(
            key: const Key('template-rename-save'),
            label: 'Guardar',
            icon: Icons.check_rounded,
            onTap: ok ? () => Navigator.of(context).pop(_name) : null,
          ),
        ],
      ),
    );
  }
}

class _ExerciseLine extends StatelessWidget {
  const _ExerciseLine({required this.e});
  final RoutineExercise e;

  @override
  Widget build(BuildContext context) {
    final reps = e.durationS != null
        ? '${e.durationS} s'
        : e.repsMin == e.repsMax
        ? '${e.repsMin}'
        : '${e.repsMin}–${e.repsMax}';
    final what = [muscleLabel(e.exercise.primaryMuscle), equipmentLabel(e.exercise.equipment)].where((s) => s.isNotEmpty).join(' · ');
    final note = e.notes?.trim() ?? '';
    return MergeSemantics(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 12, 18, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(e.exercise.name, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700)),
            const SizedBox(height: 2),
            Muted('${e.sets} × $reps · descanso ${e.restSeconds} s${what.isEmpty ? '' : ' · $what'}', size: 13.5),
            if (note.isNotEmpty) ...[const SizedBox(height: 4), Text('«$note»', style: const TextStyle(fontSize: 13.5, fontStyle: FontStyle.italic))],
          ],
        ),
      ),
    );
  }
}
