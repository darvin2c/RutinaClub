import 'package:material_ui/material_ui.dart';

import '../../models/training.dart';
import '../common.dart';

/// Ficha del ejercicio: músculos, equipo, pasos y consejos.
Future<void> showExerciseSheet(BuildContext context, Exercise e) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        maxChildSize: 0.95,
        builder: (context, scroll) => ExerciseDetail(exercise: e, controller: scroll),
      ),
    );

class ExerciseDetail extends StatelessWidget {
  const ExerciseDetail({super.key, required this.exercise, this.controller});
  final Exercise exercise;
  final ScrollController? controller;

  @override
  Widget build(BuildContext context) {
    final e = exercise;
    final g = context.grays;
    return ListView(
      key: const Key('exercise-detail'),
      controller: controller,
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 32),
      children: [
        Text(e.name, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
        const SizedBox(height: 12),
        Container(
          height: 180,
          decoration: BoxDecoration(color: g.muted, borderRadius: BorderRadius.circular(20)),
          child: e.mediaUrl != null
              ? ClipRRect(borderRadius: BorderRadius.circular(20), child: ApiImage(e.mediaUrl!))
              : Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.accessibility_new_rounded, size: 48, color: g.mutedForeground),
                    const SizedBox(height: 6),
                    const Muted('Demostración próximamente'),
                  ],
                ),
        ),
        const SizedBox(height: 14),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _Tag(text: muscleName(e.primaryMuscle), strong: true),
            for (final m in e.secondaryMuscles) _Tag(text: muscleName(m)),
            _Tag(text: equipmentNames[e.equipment] ?? e.equipment, icon: Icons.fitness_center_rounded),
            _Tag(text: _cap(e.level), icon: Icons.signal_cellular_alt_rounded),
          ],
        ),
        if (e.instructions.isNotEmpty) ...[
          const SizedBox(height: 16),
          const SectionTitle('Cómo se hace'),
          for (var i = 0; i < e.instructions.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  CircleAvatar(
                    radius: 12,
                    backgroundColor: g.secondary,
                    child: Text('${i + 1}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(child: Text(e.instructions[i], style: const TextStyle(height: 1.35))),
                ],
              ),
            ),
        ],
        if (e.tips.isNotEmpty) ...[
          const SizedBox(height: 8),
          const SectionTitle('Consejos'),
          for (final t in e.tips)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.lightbulb_outline_rounded, size: 18, color: g.mutedForeground),
                  const SizedBox(width: 8),
                  Expanded(child: Text(t, style: const TextStyle(height: 1.35))),
                ],
              ),
            ),
        ],
      ],
    );
  }

  static String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);
}

class _Tag extends StatelessWidget {
  const _Tag({required this.text, this.icon, this.strong = false});
  final String text;
  final IconData? icon;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: strong ? g.foreground : g.secondary,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[Icon(icon, size: 14, color: g.mutedForeground), const SizedBox(width: 4)],
          Text(
            text,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: strong ? g.card : g.foreground),
          ),
        ],
      ),
    );
  }
}
