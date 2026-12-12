import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/format.dart';
import '../../models/training.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/mesh.dart';
import '../fx/motion.dart';

/// La mejor marca de la persona en un ejercicio (sin red, nada: la ficha no muestra un hueco).
final exerciseRecordProvider = FutureProvider.autoDispose.family<ExerciseRecord?, String>((ref, id) async {
  try {
    return (await ref.read(servicesProvider).training.history(id)).record;
  } catch (_) {
    return null;
  }
});

/// Ficha del ejercicio: qué músculos trabaja, lo que pide el plan, la nota del entrenador, los
/// pasos, consejos y errores comunes.
Future<void> showExerciseSheet(BuildContext context, RoutineExercise re, {bool fromPlan = true}) {
  HapticFeedback.lightImpact();
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    // Encima de la barra flotante de las pestañas.
    useRootNavigator: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    barrierColor: Colors.black.withValues(alpha: 0.45),
    builder: (context) => DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.9,
      minChildSize: 0.5,
      maxChildSize: 1,
      builder: (context, scroll) => ExerciseDetail(item: re, controller: scroll, fromPlan: fromPlan),
    ),
  );
}

/// Separa los consejos de los errores a evitar (la API los trae juntos en `tips`).
bool isMistake(String tip) =>
    RegExp(r'(^|[\s,;(])(no|evita|evites|nunca|cuidado con)\s', caseSensitive: false).hasMatch(tip);

/// La ficha desde la biblioteca del profesional: el ejercicio solo, sin lo del plan (series, marca, nota).
Future<void> showLibraryExerciseSheet(BuildContext context, Exercise e) => showExerciseSheet(
  context,
  RoutineExercise(id: '', order: 0, exercise: e, sets: 0, repsMin: 0, repsMax: 0, restSeconds: 0),
  fromPlan: false,
);

class ExerciseDetail extends ConsumerWidget {
  const ExerciseDetail({super.key, required this.item, this.controller, this.fromPlan = true});
  final RoutineExercise item;
  final ScrollController? controller;

  /// false: se abre desde la biblioteca; no hay plan, ni marca ni nota del entrenador.
  final bool fromPlan;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final g = b.grays;
    final e = item.exercise;
    final author = ref.watch(planAuthorProvider);
    final coach = !fromPlan ? '' : (author.ai ? 'tu entrenador IA' : author.name.split(' ').first);
    final record = fromPlan ? ref.watch(exerciseRecordProvider(e.id)).value : null;
    final tips = e.tips.where((t) => !isMistake(t)).toList();
    final mistakes = e.tips.where(isMistake).toList();
    final note = item.notes?.trim() ?? '';

    final sections = <Widget>[
      if (fromPlan) _PlanStrip(item: item),
      if (record != null && record.weightKg > 0) ...[const SizedBox(height: 10), _RecordRow(record: record)],
      if (note.isNotEmpty) ...[const SizedBox(height: 22), _CoachNote(note: note, coach: coach)],
      if (e.instructions.isNotEmpty) ...[
        const _Heading('Cómo se hace'),
        for (var i = 0; i < e.instructions.length; i++)
          _Step(number: i + 1, text: e.instructions[i], last: i == e.instructions.length - 1),
      ],
      if (tips.isNotEmpty) ...[
        const _Heading('Consejos'),
        _TipCard(items: tips, icon: Icons.lightbulb_rounded, key: const Key('exercise-tips')),
      ],
      if (mistakes.isNotEmpty) ...[
        const _Heading('Errores comunes'),
        _TipCard(items: mistakes, icon: Icons.do_not_disturb_on_rounded, warning: true, key: const Key('exercise-mistakes')),
      ],
    ];

    return ClipRRect(
      borderRadius: const BorderRadius.vertical(top: Radius.circular(32)),
      child: ColoredBox(
        color: g.canvas,
        child: ListView(
          key: const Key('exercise-detail'),
          controller: controller,
          padding: EdgeInsets.only(bottom: 30 + MediaQuery.paddingOf(context).bottom),
          children: [
            _Hero(exercise: e),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 18, 18, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (var i = 0; i < sections.length; i++) Entrance(index: i.clamp(0, 8), dy: 18, child: sections[i]),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Cabecera con la malla de la marca: nombre, músculos (el principal destacado), equipo y nivel.
class _Hero extends StatelessWidget {
  const _Hero({required this.exercise});
  final Exercise exercise;

  static String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

  @override
  Widget build(BuildContext context) {
    final e = exercise;
    // Sobre la malla, la letra de la marca: blanca en un color fuerte (el naranja incluido), grafito en uno claro.
    final ink = context.brand.onMesh;
    return BrandMesh(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 12, 22, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 5,
                decoration: BoxDecoration(color: ink.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(3)),
              ),
            ),
            const SizedBox(height: 20),
            Text(
              'MÚSCULOS QUE TRABAJAS',
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, letterSpacing: 1.4, color: context.brand.meshInk(0.75)),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                _MuscleChip(text: muscleName(e.primaryMuscle), primary: true, key: const Key('muscle-primary')),
                for (final m in e.secondaryMuscles) _MuscleChip(text: muscleName(m)),
              ],
            ),
            const SizedBox(height: 18),
            Text(
              e.name,
              style: TextStyle(fontSize: 30, height: 1.1, fontWeight: FontWeight.w800, letterSpacing: -1, color: ink),
            ),
            const SizedBox(height: 10),
            // merge: con `DefaultTextStyle` a secas se perdía la letra de la app.
            DefaultTextStyle.merge(
              style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: context.brand.meshInk(0.85)),
              child: Wrap(
                spacing: 16,
                runSpacing: 6,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.fitness_center_rounded, size: 16, color: context.brand.meshInk(0.85)),
                      const SizedBox(width: 6),
                      Flexible(child: Text(_cap(equipmentNames[e.equipment] ?? e.equipment))),
                    ],
                  ),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [_LevelBars(level: e.level), const SizedBox(width: 6), Text(_cap(e.level))],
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

class _MuscleChip extends StatelessWidget {
  const _MuscleChip({super.key, required this.text, this.primary = false});
  final String text;
  final bool primary;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final ink = b.onMesh;
    return Container(
      padding: EdgeInsets.symmetric(horizontal: primary ? 12 : 11, vertical: 7),
      decoration: BoxDecoration(
        color: primary ? ink : b.meshChip(0.18),
        borderRadius: BorderRadius.circular(20),
        border: primary ? null : Border.all(color: ink.withValues(alpha: 0.28)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (primary) ...[Icon(Icons.bolt_rounded, size: 15, color: b.fill), const SizedBox(width: 3)],
          // Un nombre largo («Isquiotibiales · principal») a 360 dp con letra grande pasa a dos renglones.
          Flexible(
            child: Text(
              primary ? '$text · principal' : text,
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: primary ? b.fill : ink),
            ),
          ),
        ],
      ),
    );
  }
}

/// Tres barritas: cuántas llenas según el nivel.
class _LevelBars extends StatelessWidget {
  const _LevelBars({required this.level});
  final String level;

  @override
  Widget build(BuildContext context) {
    final ink = context.brand.onMesh;
    final n = switch (level) { 'avanzado' => 3, 'intermedio' => 2, _ => 1 };
    return Row(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        for (var i = 0; i < 3; i++)
          Container(
            margin: const EdgeInsets.only(right: 2),
            width: 4,
            height: 7.0 + i * 4,
            decoration: BoxDecoration(
              color: ink.withValues(alpha: i < n ? 0.95 : 0.3),
              borderRadius: BorderRadius.circular(2),
            ),
          ),
      ],
    );
  }
}

/// Lo que pide la rutina para este ejercicio.
class _PlanStrip extends StatelessWidget {
  const _PlanStrip({required this.item});
  final RoutineExercise item;

  @override
  Widget build(BuildContext context) {
    final w = item.targetWeightKg;
    final cells = [
      ('${item.sets}', 'series'),
      (item.repsLabel, item.timed ? 'tiempo' : 'reps'),
      (restLabel(item.restSeconds), 'descanso'),
      if (w != null && w > 0) ('${decimal(w)} kg', 'peso'),
    ];
    return Surface(
      key: const Key('exercise-plan'),
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6),
      child: Row(
        children: [
          for (var i = 0; i < cells.length; i++) ...[
            if (i > 0) Container(width: 1, height: 34, color: context.grays.border.withValues(alpha: 0.7)),
            Expanded(
              child: Column(
                children: [
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      cells[i].$1,
                      maxLines: 1,
                      style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: -0.5, fontFeatures: [FontFeature.tabularFigures()]),
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(cells[i].$2, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.grays.mutedForeground)),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

}

class _RecordRow extends StatelessWidget {
  const _RecordRow({required this.record});
  final ExerciseRecord record;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Container(
      key: const Key('exercise-record'),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(18)),
      child: Row(
        children: [
          Icon(Icons.emoji_events_rounded, size: 20, color: b.softForeground),
          const SizedBox(width: 10),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: [
                  const TextSpan(text: 'Tu mejor marca: '),
                  TextSpan(text: '${decimal(record.weightKg)} kg × ${record.reps}', style: const TextStyle(fontWeight: FontWeight.w900)),
                  if (record.date.isNotEmpty) TextSpan(text: ' · ${friendlyDate(record.date).toLowerCase()}'),
                ],
              ),
              style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: b.softForeground),
            ),
          ),
        ],
      ),
    );
  }
}

/// La nota que dejó el entrenador para este ejercicio en la rutina.
class _CoachNote extends StatelessWidget {
  const _CoachNote({required this.note, required this.coach});
  final String note;
  final String coach;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Container(
      key: const Key('exercise-note'),
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
      decoration: BoxDecoration(
        color: g.card,
        borderRadius: BorderRadius.circular(24),
        border: Border(left: BorderSide(color: b.fill, width: 4)),
        boxShadow: b.softShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.format_quote_rounded, size: 22, color: b.fill),
              const SizedBox(width: 6),
              Text(
                coach.isEmpty ? 'Nota de tu entrenador' : 'Nota de $coach',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, letterSpacing: 0.2, color: b.primary),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(note, style: const TextStyle(fontSize: 16, height: 1.4, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 28, 4, 12),
        child: Text(text, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800, letterSpacing: -0.5)),
      );
}

/// Un paso: número en el degradado de la marca y una línea que lo une con el siguiente.
class _Step extends StatelessWidget {
  const _Step({required this.number, required this.text, required this.last});
  final int number;
  final String text;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      label: 'Paso $number. $text',
      excludeSemantics: true,
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              width: 34,
              child: Column(
                children: [
                  Container(
                    width: 30,
                    height: 30,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      gradient: b.heroGradient,
                      shape: BoxShape.circle,
                      boxShadow: b.lift,
                    ),
                    child: Text('$number', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: b.fillForeground)),
                  ),
                  if (!last)
                    Expanded(
                      child: Container(
                        width: 2,
                        margin: const EdgeInsets.symmetric(vertical: 4),
                        decoration: BoxDecoration(color: b.fill.withValues(alpha: 0.22), borderRadius: BorderRadius.circular(1)),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Padding(
                padding: EdgeInsets.only(top: 4, bottom: last ? 0 : 18),
                child: Text(text, style: const TextStyle(fontSize: 15.5, height: 1.42, fontWeight: FontWeight.w500)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TipCard extends StatelessWidget {
  const _TipCard({super.key, required this.items, required this.icon, this.warning = false});
  final List<String> items;
  final IconData icon;
  final bool warning;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final red = b.dark ? const Color(0xffff7a7a) : const Color(0xffb42323);
    final accent = warning ? red : b.softForeground;
    return Surface(
      padding: const EdgeInsets.fromLTRB(14, 14, 16, 4),
      child: Column(
        children: [
          for (final t in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: warning ? red.withValues(alpha: b.dark ? 0.16 : 0.1) : b.soft,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Icon(icon, size: 17, color: accent),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(top: 5),
                      child: Text(t, style: TextStyle(fontSize: 14.5, height: 1.4, fontWeight: FontWeight.w500, color: g.foreground)),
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
