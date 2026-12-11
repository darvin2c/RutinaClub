import 'package:material_ui/material_ui.dart';

import '../fx/kit.dart';

/// Qué arma el profesional: rutinas, dietas o ambas (la API pide 1 o 2 disciplinas).
class DisciplinePicker extends StatelessWidget {
  const DisciplinePicker({super.key, required this.selected, required this.onChanged});

  final List<String> selected;
  final ValueChanged<List<String>> onChanged;

  static const options = <(String, String, List<String>)>[
    ('training', 'Rutinas', ['training']),
    ('nutrition', 'Dietas', ['nutrition']),
    ('both', 'Las dos', ['training', 'nutrition']),
  ];

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [
      for (final (key, label, value) in options)
        Pill(
          key: Key('discipline-$key'),
          label: label,
          selected: selected.length == value.length && selected.every(value.contains),
          onTap: () => onChanged(value),
        ),
    ],
  );
}
