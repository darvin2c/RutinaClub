import 'json.dart';

class Macros {
  const Macros({this.kcal = 0, this.proteinG = 0, this.carbsG = 0, this.fatG = 0});

  factory Macros.fromJson(Json j) => Macros(
        kcal: toDoubleOr(j['kcal']),
        proteinG: toDoubleOr(j['proteinG']),
        carbsG: toDoubleOr(j['carbsG']),
        fatG: toDoubleOr(j['fatG']),
      );

  static Macros? maybe(Object? v) => v is Map ? Macros.fromJson(asJson(v)) : null;

  final double kcal;
  final double proteinG;
  final double carbsG;
  final double fatG;

  Macros operator +(Macros o) =>
      Macros(kcal: kcal + o.kcal, proteinG: proteinG + o.proteinG, carbsG: carbsG + o.carbsG, fatG: fatG + o.fatG);
}

class Portion {
  const Portion({required this.label, required this.grams});
  final String label;
  final double grams;
}

class Food {
  const Food({
    required this.id,
    required this.name,
    required this.group,
    this.isDish = false,
    required this.per100g,
    this.portions = const [],
    this.source = '',
  });

  factory Food.fromJson(Json j) => Food(
        id: str(j['id']) ?? '',
        name: str(j['name']) ?? '',
        group: str(j['group']) ?? '',
        isDish: j['isDish'] == true,
        per100g: Macros.fromJson(asJson(j['per100g'])),
        portions: listOf(j['portions'], (p) => Portion(label: str(p['label']) ?? '', grams: toDoubleOr(p['grams']))),
        source: str(j['source']) ?? '',
      );

  final String id;
  final String name;
  final String group;
  final bool isDish;
  final Macros per100g;
  final List<Portion> portions;
  final String source;

  /// Macros para unos gramos, desde la tabla (nunca de un modelo de IA).
  Macros forGrams(double grams) {
    final f = grams / 100;
    return Macros(
      kcal: per100g.kcal * f,
      proteinG: per100g.proteinG * f,
      carbsG: per100g.carbsG * f,
      fatG: per100g.fatG * f,
    );
  }
}

class Meal {
  const Meal({
    required this.id,
    required this.name,
    required this.time,
    required this.order,
    this.exchanges = const {},
    this.exampleMenu,
    this.items = const [],
  });

  factory Meal.fromJson(Json j) => Meal(
        id: str(j['id']) ?? '',
        name: str(j['name']) ?? '',
        time: str(j['time']) ?? '',
        order: toInt(j['order']) ?? 0,
        exchanges: asJson(j['exchanges']).map((k, v) => MapEntry(k, toDoubleOr(v))),
        exampleMenu: str(j['exampleMenu']),
        items: listOf(j['items'], (i) => i),
      );

  /// Los alimentos de la comida, tal como los manda la API (dietas por alimentos, como las de la IA):
  /// `{ id, foodId, food: { name, group }, portion: { label, grams, count }, macros }`. Vacío en las de intercambios.
  final List<Json> items;

  final String id;
  final String name;
  final String time;
  final int order;
  final Map<String, double> exchanges;
  final String? exampleMenu;

  Json toJson() =>
      {'id': id, 'name': name, 'time': time, 'order': order, 'exchanges': exchanges, 'exampleMenu': exampleMenu, 'items': items};
}

class Diet {
  const Diet({
    required this.id,
    required this.name,
    required this.kcalTarget,
    required this.proteinG,
    required this.carbsG,
    required this.fatG,
    this.notes,
    required this.meals,
  });

  factory Diet.fromJson(Json j) {
    final meals = listOf(j['meals'], Meal.fromJson)..sort((a, b) => a.order.compareTo(b.order));
    return Diet(
      id: str(j['id']) ?? '',
      name: str(j['name']) ?? '',
      kcalTarget: toDoubleOr(j['kcalTarget']),
      proteinG: toDoubleOr(j['proteinG']),
      carbsG: toDoubleOr(j['carbsG']),
      fatG: toDoubleOr(j['fatG']),
      notes: str(j['notes']),
      meals: meals,
    );
  }

  final String id;
  final String name;
  final double kcalTarget;
  final double proteinG;
  final double carbsG;
  final double fatG;
  final String? notes;
  final List<Meal> meals;

  /// Por alimentos de la tabla (no solo un menú de ejemplo): la IA puede llevarla a la meta de un cliente.
  bool get byFood => meals.any((m) => m.items.isNotEmpty);

  Macros get targets => Macros(kcal: kcalTarget, proteinG: proteinG, carbsG: carbsG, fatG: fatG);

  Json toJson() => {
        'id': id,
        'name': name,
        'kcalTarget': kcalTarget,
        'proteinG': proteinG,
        'carbsG': carbsG,
        'fatG': fatG,
        'notes': notes,
        'meals': meals.map((m) => m.toJson()).toList(),
      };
}

class FoodLog {
  const FoodLog({
    required this.id,
    required this.date,
    required this.mealName,
    required this.foodId,
    required this.foodName,
    required this.grams,
    required this.macros,
    required this.source,
    this.photoUrl,
  });

  factory FoodLog.fromJson(Json j) {
    final food = asJson(j['food']);
    return FoodLog(
      id: str(j['id']) ?? '',
      date: str(j['date']) ?? '',
      mealName: str(j['mealName']) ?? '',
      foodId: str(food['id']) ?? '',
      foodName: str(food['name']) ?? '',
      grams: toDoubleOr(j['grams']),
      macros: Macros.fromJson(asJson(j['macros'])),
      source: str(j['source']) ?? 'manual',
      photoUrl: str(j['photoUrl']),
    );
  }

  final String id;
  final String date;
  final String mealName;
  final String foodId;
  final String foodName;
  final double grams;
  final Macros macros;
  final String source;
  final String? photoUrl;
}

class FoodDay {
  const FoodDay({required this.date, required this.entries, required this.totals, this.targets});

  factory FoodDay.fromJson(Json j) => FoodDay(
        date: str(j['date']) ?? '',
        entries: listOf(j['entries'], FoodLog.fromJson),
        totals: Macros.fromJson(asJson(j['totals'])),
        targets: Macros.maybe(j['targets']),
      );

  final String date;
  final List<FoodLog> entries;
  final Macros totals;
  final Macros? targets;
}

class ExchangeGroup {
  const ExchangeGroup({required this.key, required this.name});
  final String key;
  final String name;
}

class Candidate {
  const Candidate({required this.foodId, required this.name, required this.confidence});
  final String foodId;
  final String name;
  final double confidence;
}

class Box {
  const Box({required this.top, required this.left, required this.bottom, required this.right});
  final double top;
  final double left;
  final double bottom;
  final double right;
}

class DetectedComponent {
  const DetectedComponent({required this.name, required this.confidence, this.box});
  final String name;
  final double confidence;
  final Box? box;
}

class PortionOption {
  const PortionOption({required this.label, required this.factor, required this.grams});
  final String label;
  final double factor;
  final double grams;
}

class PhotoAnalysis {
  const PhotoAnalysis({
    required this.id,
    required this.provider,
    required this.imageUrl,
    required this.hasFood,
    required this.candidates,
    required this.components,
    required this.portionOptions,
    required this.suggestedFactor,
    required this.portionConfidence,
    required this.remainingToday,
  });

  factory PhotoAnalysis.fromJson(Json j) {
    final portion = asJson(j['portion']);
    return PhotoAnalysis(
      id: str(j['id']) ?? '',
      provider: str(j['provider']) ?? 'jev',
      imageUrl: str(j['imageUrl']) ?? '',
      hasFood: j['hasFood'] != false,
      candidates: listOf(
        j['candidates'],
        (c) => Candidate(
          foodId: str(c['foodId']) ?? '',
          name: str(c['name']) ?? '',
          confidence: toDoubleOr(c['confidence']),
        ),
      ),
      components: listOf(j['components'], (c) {
        final b = c['box'];
        return DetectedComponent(
          name: str(c['name']) ?? '',
          confidence: toDoubleOr(c['confidence']),
          box: b is Map
              ? Box(
                  top: toDoubleOr(b['top']),
                  left: toDoubleOr(b['left']),
                  bottom: toDoubleOr(b['bottom']),
                  right: toDoubleOr(b['right']),
                )
              : null,
        );
      }),
      portionOptions: listOf(
        portion['options'],
        (o) => PortionOption(
          label: str(o['label']) ?? '',
          factor: toDoubleOr(o['factor'], 1),
          grams: toDoubleOr(o['grams']),
        ),
      ),
      suggestedFactor: toDoubleOr(portion['suggestedFactor'], 1),
      portionConfidence: toDoubleOr(portion['confidence']),
      remainingToday: toInt(j['remainingToday']) ?? 0,
    );
  }

  final String id;
  final String provider;
  final String imageUrl;
  final bool hasFood;
  final List<Candidate> candidates;
  final List<DetectedComponent> components;
  final List<PortionOption> portionOptions;
  final double suggestedFactor;
  final double portionConfidence;
  final int remainingToday;

  bool get simulated => provider == 'simulado';
}

class PhotoConfirmation {
  const PhotoConfirmation({required this.foodLog, required this.totals, this.targets, required this.message});

  factory PhotoConfirmation.fromJson(Json j) => PhotoConfirmation(
        foodLog: FoodLog.fromJson(asJson(j['foodLog'])),
        totals: Macros.fromJson(asJson(j['totals'])),
        targets: Macros.maybe(j['targets']),
        message: str(j['message']) ?? '',
      );

  final FoodLog foodLog;
  final Macros totals;
  final Macros? targets;
  final String message;
}
