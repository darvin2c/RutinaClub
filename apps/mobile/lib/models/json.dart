// Ayudas para leer JSON del contrato (docs/API.md) sin generar código.
typedef Json = Map<String, dynamic>;

Json asJson(Object? v) => v is Map ? v.cast<String, dynamic>() : <String, dynamic>{};

List<T> listOf<T>(Object? v, T Function(Json) f) =>
    v is List ? v.map((e) => f(asJson(e))).toList() : <T>[];

double? toDouble(Object? v) => v is num ? v.toDouble() : (v is String ? double.tryParse(v) : null);

double toDoubleOr(Object? v, [double fallback = 0]) => toDouble(v) ?? fallback;

int? toInt(Object? v) => v is num ? v.toInt() : (v is String ? int.tryParse(v) : null);

String? str(Object? v) => v is String ? v : null;

List<String> strings(Object? v) => v is List ? v.whereType<String>().toList() : <String>[];

DateTime? parseDate(Object? v) => v is String ? DateTime.tryParse(v) : null;

/// Un día del contrato (`YYYY-MM-DD`).
String dayKey(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
