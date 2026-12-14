import '../models/diet.dart';
import '../models/training.dart';

/// La biblioteca del profesional: alimentos de las Tablas Peruanas y sus plantillas.

/// Una página de una lista larga (la API manda la siguiente en `X-Next-Cursor`).
class LibraryPage<T> {
  const LibraryPage(this.items, {this.nextCursor});
  final List<T> items;
  final String? nextCursor;
}

/// Los grupos de alimentos de la tabla (`FOOD_GROUPS` del seed), como se leen.
const foodGroupLabels = {
  'cereales': 'Cereales',
  'tuberculos': 'Tubérculos',
  'leguminosas': 'Menestras',
  'verduras': 'Verduras',
  'frutas': 'Frutas',
  'lacteos': 'Lácteos',
  'carnes': 'Carnes',
  'huevos': 'Huevos',
  'pescados': 'Pescados y mariscos',
  'grasas': 'Grasas',
  'azucares': 'Azúcares',
  'bebidas': 'Bebidas',
  'otros': 'Otros',
};

String foodGroupLabel(String group) => foodGroupLabels[group] ?? (group.isEmpty ? 'Otros' : group);

enum TemplateKind { routine, diet }

/// Una plantilla del espacio: una rutina o una dieta sin cliente (`GET /api/routines` y
/// `GET /api/diets` sin `clientId`). Trae todo su contenido para verla sin otro pedido.
class LibraryTemplate {
  const LibraryTemplate.routine(Routine this.routine) : diet = null, kind = TemplateKind.routine;
  const LibraryTemplate.diet(Diet this.diet) : routine = null, kind = TemplateKind.diet;

  final TemplateKind kind;
  final Routine? routine;
  final Diet? diet;

  String get id => routine?.id ?? diet!.id;
  String get name => routine?.name ?? diet!.name;

  /// La misma plantilla con otro nombre (o como otra, con [id]): para el repositorio simulado.
  LibraryTemplate copyAs({String? id, String? name}) {
    final r = routine;
    if (r != null) {
      return LibraryTemplate.routine(
        Routine(
          id: id ?? r.id,
          name: name ?? r.name,
          description: r.description,
          startDate: r.startDate,
          createdByName: r.createdByName,
          byAi: r.byAi,
          days: r.days,
        ),
      );
    }
    final d = diet!;
    return LibraryTemplate.diet(
      Diet(
        id: id ?? d.id,
        name: name ?? d.name,
        kcalTarget: d.kcalTarget,
        proteinG: d.proteinG,
        carbsG: d.carbsG,
        fatG: d.fatG,
        notes: d.notes,
        meals: d.meals,
      ),
    );
  }

  /// "3 días · 15 ejercicios" o "1800 kcal · 5 comidas".
  String get detail {
    final r = routine;
    if (r != null) {
      final n = r.days.fold<int>(0, (s, d) => s + d.exercises.length + d.paused.length);
      return [_count(r.days.length, 'día', 'días'), _count(n, 'ejercicio', 'ejercicios')].join(' · ');
    }
    final d = diet!;
    return [if (d.kcalTarget > 0) '${d.kcalTarget.round()} kcal', _count(d.meals.length, 'comida', 'comidas')].join(' · ');
  }

  static String _count(int n, String one, String many) => '$n ${n == 1 ? one : many}';
}
