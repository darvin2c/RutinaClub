import 'package:clock/clock.dart' as time;
import 'package:intl/intl.dart';

const locale = 'es_PE';

String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

/// "Martes 8 de diciembre"
String longDay(DateTime d) => _cap(DateFormat("EEEE d 'de' MMMM", locale).format(d));

/// "8 dic." desde `YYYY-MM-DD`.
String shortDate(String day) {
  final d = DateTime.tryParse(day);
  return d == null ? day : DateFormat('d MMM', locale).format(d);
}

/// "8 dic. 2026"
String mediumDate(String day) {
  final d = DateTime.tryParse(day);
  return d == null ? day : DateFormat('d MMM y', locale).format(d);
}

String timeOf(DateTime d) => DateFormat('h:mm a', locale).format(d.toLocal());

/// Inicial del día de la semana: L M M J V S D.
String weekdayLetter(DateTime d) => const ['L', 'M', 'M', 'J', 'V', 'S', 'D'][d.weekday - 1];

/// 1,450 (sin decimales).
String number(num v) => NumberFormat('#,##0', locale).format(v.round());

/// 62.5 / 60 (hasta un decimal, sin ceros de sobra).
String decimal(num? v) {
  if (v == null) return '–';
  final r = (v * 10).round() / 10;
  return r == r.roundToDouble() ? r.toStringAsFixed(0) : r.toStringAsFixed(1);
}

/// "1:12"
String clock(int seconds) {
  final s = seconds < 0 ? 0 : seconds;
  return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
}

/// "1½", "medio", etc. vienen de la API; para factores sueltos: 1, 1.5 → "1½".
String factorLabel(double f) {
  final whole = f.floor();
  final frac = f - whole;
  final half = (frac - 0.5).abs() < 0.01;
  if (whole == 0 && half) return '½';
  if (half) return '$whole½';
  return decimal(f);
}

/// "Hoy", "Ayer", "8 dic" (este año) o "8 dic 2025".
String friendlyDate(String day, {DateTime? now}) {
  final d = DateTime.tryParse(day);
  if (d == null) return day;
  final n = now ?? DateTime.now();
  final today = DateTime(n.year, n.month, n.day);
  final diff = today.difference(DateTime(d.year, d.month, d.day)).inDays;
  if (diff == 0) return 'Hoy';
  if (diff == 1) return 'Ayer';
  return DateFormat(d.year == n.year ? 'd MMM' : 'd MMM y', locale).format(d);
}

/// "Martes 8 dic" (con el año si no es este).
String weekdayDate(String day, {DateTime? now}) {
  final d = DateTime.tryParse(day);
  if (d == null) return day;
  final n = now ?? DateTime.now();
  return _cap(DateFormat(d.year == n.year ? "EEEE d MMM" : "EEEE d MMM y", locale).format(d));
}

/// "Karla Mendoza" → "KM".
String initials(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '';
  return (parts.first[0] + (parts.length > 1 ? parts[1][0] : '')).toUpperCase();
}

/// Hace cuánto, en corto: "ahora", "hace 5 min", "hace 3 h", "ayer", "hace 4 días", "el 3 dic".
String agoText(DateTime t, {DateTime? now}) {
  final n = now ?? time.clock.now();
  final d = n.difference(t);
  if (d.inMinutes < 1) return 'ahora';
  if (d.inMinutes < 60) return 'hace ${d.inMinutes} min';
  if (d.inHours < 24 && n.day == t.day) return 'hace ${d.inHours} h';
  final days = DateTime(n.year, n.month, n.day).difference(DateTime(t.year, t.month, t.day)).inDays;
  if (days <= 1) return 'ayer';
  if (days < 7) return 'hace $days días';
  return 'el ${DateFormat("d 'de' MMM", locale).format(t).replaceAll('.', '')}';
}

/// Descanso entre series: "90 s", "2 min", "2:30 min".
String restLabel(int seconds) {
  if (seconds < 120) return '$seconds s';
  final m = seconds ~/ 60, s = seconds % 60;
  return s == 0 ? '$m min' : '$m:${s.toString().padLeft(2, '0')} min';
}
