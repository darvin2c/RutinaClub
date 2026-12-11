import 'json.dart';

/// Resultado del filtro de salud (PAR-Q). Ver docs/API-IA.md §2.
class Clearance {
  const Clearance({required this.status, this.flags = const [], this.attestedAt});

  factory Clearance.fromJson(Json j) =>
      Clearance(status: str(j['status']) ?? 'clear', flags: strings(j['flags']), attestedAt: parseDate(j['attestedAt']));

  /// `clear`, `needs_clearance` o `self_attested`.
  final String status;
  final List<String> flags;
  final DateTime? attestedAt;

  /// Respondió «Sí» a algo y aún no confirma el visto bueno de un médico.
  bool get needsClearance => status == 'needs_clearance';

  Json toJson() => {'status': status, 'flags': flags, 'attestedAt': attestedAt?.toIso8601String()};
}

class ProfileOption {
  const ProfileOption({required this.value, required this.label, this.hint});

  factory ProfileOption.fromJson(Json j) =>
      ProfileOption(value: str(j['value']) ?? '', label: str(j['label']) ?? '', hint: str(j['hint']));

  final String value;
  final String label;
  final String? hint;
}

enum FieldKind { single, multi, chipsText, number, text }

class ProfileField {
  const ProfileField({
    required this.key,
    required this.kind,
    required this.label,
    this.options = const [],
    this.optional = false,
    this.placeholder,
  });

  factory ProfileField.fromJson(Json j) => ProfileField(
    key: str(j['key']) ?? '',
    kind: switch (str(j['kind'])) {
      'multi' => FieldKind.multi,
      'chips_text' => FieldKind.chipsText,
      'number' => FieldKind.number,
      'text' => FieldKind.text,
      _ => FieldKind.single,
    },
    label: str(j['label']) ?? '',
    options: listOf(j['options'], ProfileOption.fromJson),
    optional: j['optional'] == true,
    placeholder: str(j['placeholder']),
  );

  final String key;
  final FieldKind kind;
  final String label;
  final List<ProfileOption> options;
  final bool optional;
  final String? placeholder;
}

/// Un paso de la ficha guiada (`GET /api/me/profile/questions`).
class ProfileStep {
  const ProfileStep({required this.key, required this.title, this.hint, required this.fields});

  factory ProfileStep.fromJson(Json j) => ProfileStep(
    key: str(j['key']) ?? '',
    title: str(j['title']) ?? '',
    hint: str(j['hint']),
    fields: listOf(j['fields'], ProfileField.fromJson),
  );

  final String key;
  final String title;
  final String? hint;
  final List<ProfileField> fields;

  /// El filtro de salud: sus respuestas van a `POST /api/onboarding/direct`, no a la ficha.
  bool get isHealth => fields.isNotEmpty && fields.every((f) => f.key.startsWith('parq.'));
}

/// Una invitación por su id (`/invitacion/<id>`, por correo) o por su código (`/i/<código>`, por enlace).
class InviteRef {
  const InviteRef.id(String this.id) : code = null;
  const InviteRef.code(String this.code) : id = null;

  final String? id;
  final String? code;

  bool get isLink => code != null;

  @override
  bool operator ==(Object other) => other is InviteRef && other.id == id && other.code == code;

  @override
  int get hashCode => Object.hash(id, code);

  @override
  String toString() => isLink ? 'código $code' : 'id $id';
}

/// Los códigos de enlace: 8 letras y números sin los que se confunden (como en la API).
final inviteCodeRe = RegExp(r'^[a-km-zA-HJ-NP-Z2-9]{6,12}$');

/// Lo que se pegó o se abrió: un enlace `/i/<código>`, uno `/invitacion/<id>` o el código solo.
InviteRef? inviteRefFrom(String text) {
  final t = text.trim();
  if (t.isEmpty) return null;
  final uri = Uri.tryParse(t);
  final segments = uri != null && uri.hasScheme
      ? [if (uri.scheme == 'rutinaclub' && uri.host.isNotEmpty) uri.host, ...uri.pathSegments]
      : t.split('/').where((s) => s.isNotEmpty).toList();
  for (var i = 0; i + 1 < segments.length; i++) {
    final next = segments[i + 1].split(RegExp(r'[?#]')).first;
    if (next.isEmpty) continue;
    if (segments[i] == 'i') return InviteRef.code(next);
    if (segments[i] == 'invitacion') return InviteRef.id(next);
  }
  if (uri != null && uri.hasScheme) {
    final last = segments.isEmpty ? '' : segments.last;
    if (last.isEmpty) return null;
    return inviteCodeRe.hasMatch(last) ? InviteRef.code(last) : InviteRef.id(last);
  }
  if (inviteCodeRe.hasMatch(t)) return InviteRef.code(t);
  return RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(t) ? InviteRef.id(t) : null;
}
