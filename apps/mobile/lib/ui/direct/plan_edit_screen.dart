// El usuario directo edita a mano su rutina o su dieta: la misma mesa de trabajo del profesional (quitar, agregar,
// ordenar, cambiar, días y comidas), sobre su propio plan. Nada cambia hasta que guarda; nadie más lo aprueba.

import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../models/json.dart';
import '../../pro/ai_thread.dart';
import '../../pro/api_ai.dart';
import '../../pro/models.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../hilo/editar.dart';
import '../hilo/hilo.dart';
import '../pro/thread_screen.dart' show ThreadController;

/// `/mi-plan/editar?tipo=rutina|dieta`.
String editMyPlanPath(DraftKind kind) =>
    Uri(path: '/mi-plan/editar', queryParameters: {'tipo': kind == DraftKind.diet ? 'dieta' : 'rutina'}).toString();

/// Las rutas de la mesa de trabajo son las del profesional; abrir, guardar y descartar son las del directo
/// (`/api/me/plan/edit`). El hilo no tiene chat ni eventos en vivo.
class SelfPlanAi extends ApiAiRepository {
  SelfPlanAi(super.api, this.planKind);
  final DraftKind planKind;

  /// Abre su edición (la que dejó abierta, o una nueva con el plan de hoy). Ignora [threadId]: si el plan cambió
  /// mientras tanto, la API empieza otra.
  @override
  Future<AiSnapshot> load(String threadId) async {
    final j = asJson(await api.post('/api/me/plan/edit', body: {'kind': planKind == DraftKind.diet ? 'diet' : 'routine'}));
    final v = versionFromJson(asJson(j['version']));
    return AiSnapshot(
      thread: AiThreadInfo(
        id: str(j['threadId']) ?? '',
        kind: planKind,
        title: planKind == DraftKind.diet ? 'Mi plan de comidas' : 'Mi rutina',
        clientName: '',
        clientId: 'me',
        draftId: str(j['draftId']),
        currentVersion: v.number,
        adjust: true,
      ),
      version: v,
    );
  }

  @override
  Stream<AiThreadEvent> watch(String threadId) => const Stream.empty();

  Future<void> save(String threadId, int version, String key) =>
      api.post('/api/me/plan/edit/$threadId/apply', body: {'version': version, 'idempotencyKey': key});

  Future<void> discard(String threadId) => api.post('/api/me/plan/edit/$threadId/discard');
}

/// «Editar» junto al nombre de su rutina o en Comer (solo el directo).
class EditMyPlanButton extends StatelessWidget {
  const EditMyPlanButton({super.key, required this.kind});
  final DraftKind kind;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      button: true,
      label: kind == DraftKind.diet ? 'Editar mi plan de comidas' : 'Editar mi rutina',
      excludeSemantics: true,
      child: Material(
        color: b.soft.withValues(alpha: b.dark ? 0.35 : 0.8),
        shape: const StadiumBorder(),
        child: InkWell(
          key: Key(kind == DraftKind.diet ? 'edit-my-diet' : 'edit-my-routine'),
          customBorder: const StadiumBorder(),
          onTap: () => context.push(editMyPlanPath(kind)),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 44),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.edit_outlined, size: 17, color: b.softForeground),
                  const SizedBox(width: 6),
                  Text('Editar', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: b.softForeground)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class PlanEditScreen extends ConsumerStatefulWidget {
  const PlanEditScreen({super.key, required this.kind});
  final DraftKind kind;

  @override
  ConsumerState<PlanEditScreen> createState() => _PlanEditScreenState();
}

class _PlanEditScreenState extends ConsumerState<PlanEditScreen> {
  late final SelfPlanAi _ai = SelfPlanAi(ref.read(servicesProvider).api, widget.kind);
  late final ThreadController _c = ThreadController(
    _ai,
    onNotice: (t) {
      if (mounted) context.toast(t);
    },
  )..editMode = true;
  bool _saving = false;
  String? _error;
  List<SafetyNote> _blocked = const [];

  bool get _diet => widget.kind == DraftKind.diet;
  bool get _changed => _c.version != null && !_c.unchangedAdjust;

  @override
  void initState() {
    super.initState();
    _c.addListener(_onChange);
    unawaited(_c.openThread(''));
  }

  void _onChange() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _c.removeListener(_onChange);
    _c.dispose();
    super.dispose();
  }

  late final _actions = DraftActions(
    onRemove: (r) => _edited(_c.removeRow(r)),
    onAdd: _add,
    onMove: (r, i) => _edited(_c.moveRow(r, i)),
    onSection: _section,
    onAddSection: _addSection,
    onSearch: (r) => showCatalogPicker(context, title: 'Cambiar «${r.name}» por', diet: _diet, search: _c.search, current: r.refId),
  );

  /// Un cambio nuevo borra el aviso de lo que no se pudo guardar.
  Future<void> _edited(Future<bool> change) async {
    if (_error != null || _blocked.isNotEmpty) {
      setState(() {
        _error = null;
        _blocked = const [];
      });
    }
    await change;
  }

  Future<void> _add(DraftSection section) async {
    final pick = await showCatalogPicker(
      context,
      title: _diet ? 'Agregar a ${section.name ?? section.title}' : 'Agregar al ${section.name ?? section.title}',
      diet: _diet,
      search: _c.search,
    );
    if (pick != null) await _edited(_c.addRow(section, pick));
  }

  Future<void> _addSection() async {
    if (!_diet) {
      await _edited(_c.addSection());
      return;
    }
    final meal = await showNewMealSheet(context, all: _c.version?.sections ?? const []);
    if (meal == null || meal.name == null) return;
    await _edited(_c.addSection(name: meal.name, time: meal.time));
  }

  Future<void> _section(DraftSection section) async {
    final all = _c.version?.sections ?? const <DraftSection>[];
    final edit = await showSectionSheet(context, section: section, all: all, diet: _diet);
    if (edit == null || edit.isEmpty) return;
    await _edited(
      edit.remove
          ? _c.removeSection(section)
          : _c.editSection(section, name: edit.name, weekday: edit.weekday, time: edit.time),
    );
  }

  Future<void> _save() async {
    final id = _c.thread?.id;
    final v = _c.version;
    if (id == null || v == null || _saving) return;
    setState(() {
      _saving = true;
      _error = null;
      _blocked = const [];
    });
    try {
      final key = 'self-${DateTime.now().microsecondsSinceEpoch}-${Random().nextInt(1 << 30)}';
      await _ai.save(id, v.number, key);
      ref.invalidate(planProvider);
      HapticFeedback.mediumImpact();
      if (mounted) {
        context.toast(_diet ? 'Listo: tu plan de comidas quedó así' : 'Listo: tu rutina quedó así');
        context.pop();
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      HapticFeedback.heavyImpact();
      setState(() {
        _saving = false;
        _blocked = [
          for (final w in listOfJson(e.details?['warnings'])) safetyFromJson(w),
        ];
        // Con avisos, la lista dice qué; el texto de arriba solo dice qué hacer (sin repetir el mismo aviso).
        _error = _blocked.isNotEmpty
            ? 'No se guardó: esto no te conviene. Deshaz ese cambio o elige otro.'
            : switch (e.reason) {
                'SUPERSEDED' => 'Tu plan cambió mientras editabas. Te abro el de hoy para que lo vuelvas a editar.',
                _ => e.message,
              };
      });
      if (e.reason == 'SUPERSEDED' || e.reason == 'VERSION_CHANGED') await _c.openThread('');
    } catch (_) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = 'No pudimos guardar. Vuelve a intentarlo.';
        });
      }
    }
  }

  Future<bool> _discard() async {
    final ok = await showConfirmSheet(
      context,
      title: '¿Descartar los cambios?',
      message: _diet ? 'Tu plan de comidas queda como estaba.' : 'Tu rutina queda como estaba.',
      confirm: 'Descartar',
      cancel: 'Seguir',
      icon: Icons.delete_outline_rounded,
    );
    if (!ok || !mounted) return false;
    final id = _c.thread?.id;
    try {
      if (id != null) await _ai.discard(id);
    } catch (_) {
      // Si no hay red queda abierta: la próxima vez sigue donde la dejó.
    }
    if (mounted) context.pop();
    return true;
  }

  Future<void> _leave() async {
    if (_changed && !_saving) {
      await _discard();
      return;
    }
    if (mounted) context.pop();
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final d = _c.draft;
    final top = MediaQuery.paddingOf(context).top;
    return PopScope(
      canPop: !_changed || _saving,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _leave();
      },
      child: Scaffold(
        backgroundColor: Colors.transparent,
        body: BrandBackdrop(
          child: Column(
            children: [
              Expanded(
                child: ListView(
                  key: const Key('plan-edit-list'),
                  padding: EdgeInsets.fromLTRB(18, top + 8, 18, 24),
                  children: [
                    Row(children: [RoundIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Volver', size: 42, onTap: _leave)]),
                    const SizedBox(height: 10),
                    ScreenTitle(
                      eyebrow: 'Editar a mano',
                      title: _diet ? 'Tu plan de comidas' : 'Tu rutina',
                      subtitle: 'Quita, agrega, ordena o cambia. Nada cambia hasta que guardes.',
                    ),
                    const SizedBox(height: 16),
                    if (d == null)
                      _c.busy
                          ? const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator()))
                          : Notice(
                              kind: NoticeKind.danger,
                              icon: Icons.error_outline_rounded,
                              text: _diet ? 'No pudimos abrir tu plan de comidas.' : 'No pudimos abrir tu rutina.',
                            )
                    else
                      DraftCard(
                        draft: d,
                        editing: _c.editing,
                        alternatives: _c.alternatives,
                        onTapRow: _c.ready || _c.editing != null ? _c.open : null,
                        onEdit: _c.edit,
                        showWhy: false,
                        actions: _c.ready ? _actions : null,
                        editMode: _c.ready,
                        adjust: true,
                        mine: true,
                      ),
                  ],
                ),
              ),
              DecoratedBox(
                decoration: BoxDecoration(
                  color: g.card,
                  border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.7))),
                ),
                child: SafeArea(
                  top: false,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_error != null) ...[
                          Notice(
                            key: const Key('plan-edit-error'),
                            kind: NoticeKind.danger,
                            icon: Icons.error_outline_rounded,
                            text: _error!,
                          ),
                          if (_blocked.isNotEmpty) ...[const SizedBox(height: 8), SafetyList(_blocked)],
                          const SizedBox(height: 10),
                        ] else if (_c.undoOffer case final o?) ...[
                          UndoSnack(text: o.text, onUndo: _c.undoOffered),
                          const SizedBox(height: 10),
                        ],
                        BrandButton(
                          key: const Key('plan-edit-save'),
                          icon: Icons.check_rounded,
                          label: 'Guardar cambios',
                          busy: _saving,
                          onTap: _changed && !_c.saving && _c.editing == null ? _save : null,
                        ),
                        if (_changed && !_saving) ...[
                          const SizedBox(height: 4),
                          TextButton(
                            key: const Key('plan-edit-discard'),
                            onPressed: _discard,
                            child: const Text('Descartar cambios'),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
