import 'package:clock/clock.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/brand/rutina_club_marca.dart';
import '../../core/theme/app_theme.dart';
import '../../data/ficha_api.dart';
import '../../models/client_profile.dart';
import '../auth/auth_screens.dart' show FormScaffold;
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/skeleton.dart';
import '../profile/profile_screen.dart' show SectionLabel, SettingsGroup, SettingsRow;

/// La ficha para corregirla a mano, sin pasar por la IA: cada dato en su fila, que abre su hoja.
/// Las lesiones van primero (cuidan qué ejercicios se eligen) y se agregan, corrigen o dan por
/// resueltas aquí mismo.
///
/// [lockConfirmed]: la persona corrige su propia ficha y no puede dar por resuelta una lesión que
/// confirmó su profesional (se lo cuenta a él). El profesional sí.
class FichaEditScreen extends StatefulWidget {
  const FichaEditScreen({
    super.key,
    required this.api,
    required this.title,
    required this.subtitle,
    this.lockConfirmed = true,
    this.self = true,
    this.direct = false,
    this.footer = const [],
    this.onSaved,
  });

  final FichaApi api;
  final String title;
  final String subtitle;
  final bool lockConfirmed;

  /// La ficha propia («tú»); si no, la de un cliente («él/ella»).
  final bool self;

  /// Entrena solo con el entrenador IA: un «sí» nuevo en su salud pide el visto bueno, como en el alta. Si tiene
  /// profesional, a él le llega el aviso.
  final bool direct;

  /// Lo que va al final (p. ej. las notas del equipo).
  final List<Widget> footer;

  /// Tras cada cambio guardado (p. ej. para refrescar la sesión).
  final VoidCallback? onSaved;

  @override
  State<FichaEditScreen> createState() => _FichaEditScreenState();
}

class _FichaEditScreenState extends State<FichaEditScreen> {
  ClientProfile? _profile;
  Object? _error;
  bool _showResolved = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final p = await widget.api.load();
      if (mounted) setState(() => _profile = p);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  /// Corre un cambio y deja la ficha como la devolvió la API. Devuelve si salió bien.
  Future<bool> _save(Future<ClientProfile> Function() run, {String done = 'Guardado.'}) async {
    try {
      final p = await run();
      if (!mounted) return true;
      setState(() => _profile = p);
      widget.onSaved?.call();
      showToast(context, done);
      return true;
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
      return false;
    }
  }

  Future<void> _edit(Widget Function(ClientProfile p) sheet) async {
    final p = _profile;
    if (p == null) return;
    final patch = await showGlassSheet<Map<String, Object?>>(context, builder: (_) => sheet(p));
    if (patch == null || patch.isEmpty) return;
    await _save(() => widget.api.patch(patch));
  }

  @override
  Widget build(BuildContext context) {
    final p = _profile;
    return FormScaffold(
      back: true,
      title: widget.title,
      subtitle: widget.subtitle,
      children: [
        if (p == null && _error != null)
          ErrorBox(error: _error!, onRetry: _load)
        else if (p == null)
          const _FichaSkeleton()
        else ...[
          _injuries(p),
          SectionLabel(_v(widget.self, 'Lo que buscas', 'Lo que busca')),
          SettingsGroup(
            children: [
              SettingsRow(
                key: const Key('ficha-edit-goal'),
                icon: Icons.flag_outlined,
                title: 'Objetivo',
                subtitle: _goalSummary(p),
                onTap: () => _edit((p) => _GoalSheet(profile: p, self: widget.self)),
              ),
              SettingsRow(
                key: const Key('ficha-edit-level'),
                icon: Icons.signal_cellular_alt_rounded,
                title: 'Experiencia',
                subtitle: levelLabels[p.level] ?? 'Sin responder',
                onTap: () => _edit(
                  (p) => _ChoiceSheet(
                    title: _v(widget.self, '¿Cuánto has entrenado?', '¿Cuánto ha entrenado?'),
                    field: 'level',
                    options: levelLabels,
                    value: p.level,
                  ),
                ),
              ),
            ],
          ),
          SectionLabel(_v(widget.self, 'Cómo entrenas', 'Cómo entrena')),
          SettingsGroup(
            children: [
              SettingsRow(
                key: const Key('ficha-edit-place'),
                icon: Icons.place_outlined,
                title: 'Dónde y con qué',
                subtitle: _placeSummary(p),
                onTap: () => _edit((p) => _PlaceSheet(profile: p, self: widget.self)),
              ),
              SettingsRow(
                key: const Key('ficha-edit-time'),
                icon: Icons.schedule_rounded,
                title: 'Días y tiempo',
                subtitle: _timeSummary(p),
                onTap: () => _edit((p) => _TimeSheet(profile: p, self: widget.self)),
              ),
            ],
          ),
          SectionLabel(_v(widget.self, 'Cómo comes', 'Cómo come')),
          SettingsGroup(
            children: [
              SettingsRow(
                key: const Key('ficha-edit-allergies'),
                icon: Icons.no_food_outlined,
                title: 'Alergias o intolerancias',
                subtitle: p.allergies.isEmpty ? 'Ninguna' : _join([for (final a in p.allergies) allergyLabels[a] ?? a]),
                onTap: () => _edit((p) => _AllergySheet(profile: p, self: widget.self)),
              ),
              SettingsRow(
                key: const Key('ficha-edit-food'),
                icon: Icons.restaurant_outlined,
                title: _v(widget.self, 'Lo que prefieres', 'Lo que prefiere'),
                subtitle: _foodSummary(p),
                onTap: () => _edit((p) => _FoodSheet(profile: p, self: widget.self)),
              ),
            ],
          ),
          SectionLabel(_v(widget.self, 'Tu cuerpo', 'Su cuerpo')),
          SettingsGroup(
            children: [
              SettingsRow(
                key: const Key('ficha-edit-body'),
                icon: Icons.straighten_rounded,
                title: 'Talla, peso y edad',
                subtitle: _bodySummary(p),
                onTap: () => _edit((p) => _BodySheet(profile: p, self: widget.self)),
              ),
            ],
          ),
          SectionLabel(_v(widget.self, 'Tu salud', 'Su salud')),
          SettingsGroup(
            children: [
              SettingsRow(
                key: const Key('ficha-edit-health'),
                icon: Icons.favorite_border_rounded,
                title: widget.self ? 'Actualizar mi salud' : 'Filtro de salud',
                subtitle: _healthSummary(p),
                onTap: widget.self && widget.api is HealthApi ? _health : () => _healthInfo(p),
              ),
            ],
          ),
          ...widget.footer,
          const SizedBox(height: 28),
        ],
      ],
    );
  }

  // ── Salud ────────────────────────────────────────────────────────────────

  String _healthSummary(ClientProfile p) {
    final c = p.parq;
    if (c == null) return 'Sin responder';
    if (c.flags.isEmpty) return 'Nada que revisar';
    final said = '${_v(widget.self, 'Marcaste', 'Marcó')}: ${parqList(c.flags)}';
    return switch (c.status) {
      'self_attested' => '$said · con visto bueno',
      'needs_clearance' => '$said · falta el visto bueno',
      _ => said,
    };
  }

  Future<void> _healthInfo(ClientProfile p) => showGlassSheet<void>(context, builder: (_) => _HealthInfo(profile: p));

  /// Rehace el filtro de salud. Solo un «sí» nuevo cambia algo: al directo se le pide el visto bueno como en el
  /// alta; con profesional, a él le llega el aviso (la API lo manda).
  Future<void> _health() async {
    final p = _profile;
    // HealthApi no es un FichaApi: sin promoción de tipo, se toma aparte.
    final api = switch (widget.api) {
      final HealthApi h => h,
      _ => null,
    };
    if (p == null || api == null) return;
    final answers = await showGlassSheet<Map<String, bool>>(context, builder: (_) => _HealthSheet(sex: p.sex));
    if (answers == null || !mounted) return;
    final before = {...?p.parq?.flags};
    try {
      final c = await api.saveParq(answers);
      final added = <String>[for (final f in c.flags) if (!before.contains(f)) f];
      await _load();
      widget.onSaved?.call();
      if (!mounted) return;
      if (added.isEmpty) {
        showToast(context, 'Guardado.');
        return;
      }
      if (!widget.direct) {
        showToast(context, 'Guardado. Tu profesional ya lo sabe y revisará tu plan.');
        return;
      }
      if (!c.needsClearance) return;
      final ok = await showConfirmSheet(
        context,
        title: 'Antes de entrenar solo, consulta a un médico.',
        message:
            'Ahora marcaste ${parqList(added)}. Con su visto bueno, la IA arma tu plan cuidando eso; mientras tanto no '
            'arma uno nuevo.',
        confirm: 'Ya tengo su visto bueno',
        cancel: 'Lo consulto y vuelvo',
        icon: Icons.favorite_border_rounded,
      );
      if (!ok) return;
      await api.attest();
      await _load();
      widget.onSaved?.call();
      if (mounted) showToast(context, 'Listo. La IA cuida eso en tu plan.');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    }
  }

  // ── Lesiones ─────────────────────────────────────────────────────────────

  Widget _injuries(ClientProfile p) {
    final active = p.activeInjuries;
    final resolved = p.resolvedInjuries;
    final g = context.grays;
    return Column(
      key: const Key('ficha-injuries'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(6, 0, 6, 10),
          child: Text(
            'LESIONES Y MOLESTIAS',
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 1.4, color: g.mutedForeground),
          ),
        ),
        Surface(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (active.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Muted(
                    p.injuriesAnswered ? 'Ninguna por ahora.' : 'Aún no se ha dicho si hay alguna.',
                    key: const Key('ficha-injuries-empty'),
                    size: 15,
                  ),
                ),
              for (final i in active) ...[
                _InjuryRow(injury: i, onTap: () => _editInjury(i)),
                const SizedBox(height: 10),
              ],
              BrandButton(
                key: const Key('ficha-injury-add'),
                label: 'Agregar una molestia',
                icon: Icons.add_rounded,
                secondary: true,
                height: 48,
                onTap: _addInjury,
              ),
              if (resolved.isNotEmpty) ...[
                const SizedBox(height: 6),
                TextButton(
                  key: const Key('ficha-injuries-resolved'),
                  onPressed: () => setState(() => _showResolved = !_showResolved),
                  style: TextButton.styleFrom(minimumSize: const Size(48, 44)),
                  child: Text(
                    _showResolved ? 'Ocultar las resueltas' : 'Ver las resueltas (${resolved.length})',
                    style: TextStyle(fontWeight: FontWeight.w800, color: g.mutedForeground),
                  ),
                ),
                AnimatedSize(
                  duration: const Duration(milliseconds: 280),
                  curve: Curves.easeOutCubic,
                  alignment: Alignment.topCenter,
                  child: !_showResolved
                      ? const SizedBox(width: double.infinity)
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            for (final i in resolved) ...[
                              _InjuryRow(injury: i, onTap: () => _editInjury(i)),
                              const SizedBox(height: 10),
                            ],
                          ],
                        ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _addInjury() async {
    final out = await showGlassSheet<({String joint, String? side, String description})>(
      context,
      builder: (_) => _InjurySheet(self: widget.self),
    );
    if (out == null) return;
    await _save(
      () => widget.api.addInjury(joint: out.joint, side: out.side, description: out.description),
      done: 'Molestia agregada.',
    );
  }

  Future<void> _editInjury(Injury i) async {
    final locked = widget.lockConfirmed && i.confirmedBy != null && i.active;
    final out = await showGlassSheet<({String? status, String? description})>(
      context,
      builder: (_) => _InjurySheet(injury: i, locked: locked, self: widget.self),
    );
    if (out == null) return;
    await _save(
      () => widget.api.updateInjury(i.id, status: out.status, description: out.description),
      done: switch (out.status) {
        'resuelta' => _v(widget.self, 'Listo, ya no te molesta.', 'Listo, quedó resuelta.'),
        'activa' => 'Volvió a la lista.',
        _ => 'Guardado.',
      },
    );
  }

  // ── Resúmenes de cada fila ───────────────────────────────────────────────

  String _goalSummary(ClientProfile p) {
    final goal = goalLabels[p.goal] ?? p.goalDetail;
    if (goal == null) return 'Sin responder';
    return p.targetWeightKg == null ? goal : '$goal · meta ${_kg(p.targetWeightKg!)}';
  }

  String _placeSummary(ClientProfile p) {
    if (p.places.isEmpty) return 'Sin responder';
    final places = _join([for (final x in p.places) placeLabels[x] ?? x]);
    if (p.places.contains('gym') || p.equipmentItems.isEmpty) return places;
    return '$places · ${_join([for (final x in p.equipmentItems) (equipmentLabels[x] ?? x).toLowerCase()])}';
  }

  String _timeSummary(ClientProfile p) {
    final parts = [
      if (p.daysPerWeek != null) p.daysPerWeek == 1 ? '1 día por semana' : '${p.daysPerWeek} días por semana',
      if (p.sessionMinutes != null) '${p.sessionMinutes} min',
    ];
    return parts.isEmpty ? 'Sin responder' : parts.join(' · ');
  }

  String _foodSummary(ClientProfile p) {
    final parts = [
      if (p.foodStyle.isNotEmpty)
        _join([
          for (final (i, x) in p.foodStyle.indexed)
            i == 0 ? (foodStyleLabels[x] ?? x) : (foodStyleLabels[x] ?? x).toLowerCase(),
        ]),
      if (p.foodDislikes.isNotEmpty) 'sin ${_join(p.foodDislikes)}',
    ];
    return parts.isEmpty ? 'Sin responder' : parts.join(' · ');
  }

  String _bodySummary(ClientProfile p) {
    final age = _age(p.birthDate);
    final parts = [
      if (p.heightCm != null) '${_num(p.heightCm!)} cm',
      if ((p.weightKg ?? p.lastWeightKg) case final w?) _kg(w),
      if (age != null) '$age años',
      if (sexLabels[p.sex] case final s? when p.sex != 'x') s,
    ];
    return parts.isEmpty ? 'Sin responder' : parts.join(' · ');
  }
}

/// «Tú» o «él/ella» según de quién es la ficha.
String _v(bool self, String you, String them) => self ? you : them;

/// Las seis preguntas del filtro de salud, completas otra vez (no se cambia una suelta): Sí o No en cada una, sin
/// nada marcado de antemano. Sin responder todas no se guarda: una sin responder no cuenta como «no».
class _HealthSheet extends StatefulWidget {
  const _HealthSheet({this.sex});
  final String? sex;

  @override
  State<_HealthSheet> createState() => _HealthSheetState();
}

class _HealthSheetState extends State<_HealthSheet> {
  final _answers = <String, bool>{};

  /// Como en el alta, la del embarazo no se le pregunta a un hombre (va en «no»).
  late final _keys = [for (final k in parqQuestions.keys) if (k != 'pregnancy' || widget.sex != 'm') k];

  @override
  Widget build(BuildContext context) {
    final done = _keys.every(_answers.containsKey);
    return _Sheet(
      title: 'Actualizar mi salud',
      hint: 'Responde las seis otra vez. Si algo cambió, tu plan lo cuida.',
      onSave: done ? () => Navigator.pop(context, {for (final k in parqQuestions.keys) k: _answers[k] ?? false}) : null,
      children: [
        for (final k in _keys) ...[
          _FieldLabel(parqQuestions[k]!),
          _Pills(
            field: 'parq-$k',
            options: const {'si': 'Sí', 'no': 'No'},
            chosen: {if (_answers[k] case final v?) v ? 'si' : 'no'},
            onTap: (v) => setState(() => _answers[k] = v == 'si'),
          ),
          const SizedBox(height: 16),
        ],
      ],
    );
  }
}

/// Lo que marcó en su filtro de salud, para su profesional: lo ve, pero solo la persona lo responde.
class _HealthInfo extends StatelessWidget {
  const _HealthInfo({required this.profile});
  final ClientProfile profile;

  @override
  Widget build(BuildContext context) {
    final c = profile.parq;
    final said = [for (final f in c?.flags ?? const <String>[]) parqShort[f] ?? f];
    return SingleChildScrollView(
      key: const Key('ficha-health-info'),
      padding: sheetPadding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Filtro de salud', style: RcFont.title(24, color: context.grays.foreground)),
          const SizedBox(height: 12),
          if (c == null)
            const Muted('Aún no lo responde.', size: 15)
          else if (said.isEmpty)
            const Muted('Respondió «no» a las seis preguntas.', size: 15)
          else
            for (final s in said)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(Icons.info_outline_rounded, size: 20, color: context.brand.primary),
                    const SizedBox(width: 10),
                    Expanded(child: Text('Marcó $s', style: const TextStyle(fontSize: 15, height: 1.35))),
                  ],
                ),
              ),
          const SizedBox(height: 12),
          const Muted('Lo responde la persona desde su app. Si marca algo nuevo, te llega un aviso.', size: 14.5),
          const SizedBox(height: 18),
          BrandButton(key: const Key('ficha-health-ok'), label: 'Entendido', onTap: () => Navigator.pop(context)),
        ],
      ),
    );
  }
}

String _num(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(1);
String _kg(double v) => '${_num(v)} kg';

String _join(List<String> xs) =>
    xs.length <= 1 ? xs.join() : '${xs.sublist(0, xs.length - 1).join(', ')} y ${xs.last}';

int? _age(String? birth) {
  final d = DateTime.tryParse(birth ?? '');
  if (d == null) return null;
  final now = clock.now();
  var age = now.year - d.year;
  if (now.month < d.month || (now.month == d.month && now.day < d.day)) age--;
  return age;
}

const _months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

String _longDate(String iso) {
  final d = DateTime.tryParse(iso);
  return d == null ? iso : '${d.day} de ${_months[d.month - 1]} de ${d.year}';
}

String _iso(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

double? _parseNum(String t) => double.tryParse(t.trim().replaceAll(',', '.'));

class _FichaSkeleton extends StatelessWidget {
  const _FichaSkeleton();

  @override
  Widget build(BuildContext context) => const Shimmer(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Bone(height: 150, radius: 28),
        SizedBox(height: 28),
        Bone(height: 130, radius: 28),
        SizedBox(height: 28),
        Bone(height: 130, radius: 28),
      ],
    ),
  );
}

/// Una lesión en la lista: zona, lo que contó y quién la confirmó.
class _InjuryRow extends StatelessWidget {
  const _InjuryRow({required this.injury, required this.onTap});
  final Injury injury;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final i = injury;
    final note = [
      if (i.confirmedBy != null) 'Confirmada por ${i.confirmedBy}',
      if (!i.active) 'Resuelta',
    ].join(' · ');
    return Semantics(
      button: true,
      label: '${i.title}. ${i.description}${note.isEmpty ? '' : '. $note'}. Corregir',
      onTap: onTap,
      excludeSemantics: true,
      child: Material(
        color: i.active ? b.soft : g.muted.withValues(alpha: 0.5),
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          key: Key('ficha-injury-${i.id}'),
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Icon(
                    i.active ? Icons.healing_rounded : Icons.check_circle_outline_rounded,
                    size: 22,
                    color: i.active ? b.softForeground : g.mutedForeground,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        i.title,
                        style: TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.w800,
                          color: i.active ? g.foreground : g.mutedForeground,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(i.description, style: TextStyle(fontSize: 14, height: 1.35, color: g.mutedForeground)),
                      if (note.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(note, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: g.mutedForeground)),
                      ],
                    ],
                  ),
                ),
                Icon(Icons.edit_outlined, size: 19, color: g.mutedForeground),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ── Hojas de edición ───────────────────────────────────────────────────────

/// El armazón de cada hoja: título, detalle, contenido y «Guardar».
class _Sheet extends StatelessWidget {
  const _Sheet({required this.title, this.hint, required this.children, required this.onSave, this.saveLabel = 'Guardar'});
  final String title;
  final String? hint;
  final List<Widget> children;
  final VoidCallback? onSave;
  final String saveLabel;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return SingleChildScrollView(
      padding: sheetPadding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: RcFont.title(24, color: g.foreground)),
          if (hint != null) ...[const SizedBox(height: 6), Muted(hint!, size: 14.5)],
          const SizedBox(height: 18),
          ...children,
          const SizedBox(height: 20),
          BrandButton(key: const Key('ficha-sheet-save'), label: saveLabel, icon: Icons.check_rounded, onTap: onSave),
        ],
      ),
    );
  }
}

class _FieldLabel extends StatelessWidget {
  const _FieldLabel(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Text(text, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: context.grays.foreground)),
  );
}

/// Píldoras de una o varias opciones. [chosen] son las claves elegidas.
class _Pills extends StatelessWidget {
  const _Pills({required this.field, required this.options, required this.chosen, required this.onTap});
  final String field;
  final Map<String, String> options;
  final Set<String> chosen;
  final ValueChanged<String> onTap;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [
      for (final e in options.entries)
        Pill(
          key: Key('ficha-opt-$field-${e.key}'),
          label: e.value,
          selected: chosen.contains(e.key),
          onTap: () {
            HapticFeedback.selectionClick();
            onTap(e.key);
          },
        ),
    ],
  );
}

class _TextBox extends StatelessWidget {
  const _TextBox({
    required this.fieldKey,
    required this.controller,
    this.hint,
    this.number = false,
    this.suffix,
    this.maxLength,
    this.multiline = false,
  });
  final Key fieldKey;
  final TextEditingController controller;
  final String? hint;
  final bool number;
  final String? suffix;
  final int? maxLength;
  final bool multiline;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    OutlineInputBorder border(Color c, [double w = 1]) =>
        OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: c, width: w));
    return TextField(
      key: fieldKey,
      controller: controller,
      keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
      inputFormatters: number ? [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))] : null,
      textCapitalization: TextCapitalization.sentences,
      maxLength: maxLength,
      minLines: multiline ? 2 : 1,
      maxLines: multiline ? 4 : 1,
      decoration: InputDecoration(
        hintText: hint,
        suffixText: suffix,
        counterText: '',
        filled: true,
        fillColor: g.card,
        border: border(g.border),
        enabledBorder: border(g.border),
        focusedBorder: border(context.brand.fill, 2),
      ),
    );
  }
}

/// Una sola opción de una lista: guarda `{field: valor}`.
class _ChoiceSheet extends StatefulWidget {
  const _ChoiceSheet({required this.title, required this.field, required this.options, this.value});
  final String title;
  final String field;
  final Map<String, String> options;
  final String? value;

  @override
  State<_ChoiceSheet> createState() => _ChoiceSheetState();
}

class _ChoiceSheetState extends State<_ChoiceSheet> {
  late String? _value = widget.value;

  @override
  Widget build(BuildContext context) => _Sheet(
    title: widget.title,
    onSave: _value == null || _value == widget.value ? null : () => Navigator.pop(context, {widget.field: _value}),
    children: [
      _Pills(
        field: widget.field,
        options: widget.options,
        chosen: {?_value},
        onTap: (v) => setState(() => _value = v),
      ),
    ],
  );
}

class _GoalSheet extends StatefulWidget {
  const _GoalSheet({required this.profile, this.self = true});
  final ClientProfile profile;
  final bool self;

  @override
  State<_GoalSheet> createState() => _GoalSheetState();
}

class _GoalSheetState extends State<_GoalSheet> {
  late String? _goal = widget.profile.goal;
  late final _target = TextEditingController(
    text: widget.profile.targetWeightKg == null ? '' : _num(widget.profile.targetWeightKg!),
  );
  late final _detail = TextEditingController(text: widget.profile.goalDetail ?? '');
  String? _error;

  @override
  void dispose() {
    _target.dispose();
    _detail.dispose();
    super.dispose();
  }

  void _submit() {
    final p = widget.profile;
    final t = _target.text.trim();
    final target = t.isEmpty ? null : _parseNum(t);
    if (t.isNotEmpty && (target == null || target < 25 || target > 300)) {
      setState(() => _error = 'Escribe un peso entre 25 y 300 kg.');
      return;
    }
    final detail = _detail.text.trim();
    Navigator.pop(context, {
      if (_goal != p.goal) 'goal': _goal,
      if (target != p.targetWeightKg) 'targetWeightKg': target,
      if ((detail.isEmpty ? null : detail) != p.goalDetail) 'goalDetail': detail.isEmpty ? null : detail,
    });
  }

  @override
  Widget build(BuildContext context) => _Sheet(
    title: _v(widget.self, '¿Qué quieres lograr?', '¿Qué quiere lograr?'),
    onSave: _goal == null ? null : _submit,
    children: [
      _Pills(field: 'goal', options: goalLabels, chosen: {?_goal}, onTap: (v) => setState(() => _goal = v)),
      const SizedBox(height: 20),
      const _FieldLabel('Peso meta (opcional)'),
      _TextBox(fieldKey: const Key('ficha-input-target'), controller: _target, number: true, suffix: 'kg', hint: 'Por ejemplo: 62'),
      if (_error != null)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Text(_error!, style: TextStyle(fontWeight: FontWeight.w700, color: RcClaro.errorTexto)),
        ),
      const SizedBox(height: 16),
      _FieldLabel(_v(widget.self, 'En tus palabras (opcional)', 'En sus palabras (opcional)')),
      _TextBox(
        fieldKey: const Key('ficha-input-goal-detail'),
        controller: _detail,
        maxLength: 200,
        multiline: true,
        hint: 'Por ejemplo: correr 10 km en abril',
      ),
    ],
  );
}

class _PlaceSheet extends StatefulWidget {
  const _PlaceSheet({required this.profile, this.self = true});
  final ClientProfile profile;
  final bool self;

  @override
  State<_PlaceSheet> createState() => _PlaceSheetState();
}

class _PlaceSheetState extends State<_PlaceSheet> {
  late final _places = {...widget.profile.places};
  late final _items = {...widget.profile.equipmentItems};
  late final _notes = TextEditingController(text: widget.profile.equipmentNotes ?? '');

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  void _toggle(Set<String> set, String v) => setState(() => set.contains(v) ? set.remove(v) : set.add(v));

  @override
  Widget build(BuildContext context) {
    final gym = _places.contains('gym');
    return _Sheet(
      title: _v(widget.self, '¿Dónde entrenas?', '¿Dónde entrena?'),
      hint: _v(widget.self, 'Así se eligen ejercicios que puedas hacer donde estás.', 'Así se eligen ejercicios que pueda hacer donde está.'),
      onSave: _places.isEmpty
          ? null
          : () {
              final notes = _notes.text.trim();
              Navigator.pop(context, {
                'equipment': {
                  'places': [for (final k in placeLabels.keys) if (_places.contains(k)) k],
                  // En un gym hay de todo (como en la ficha guiada).
                  'items': gym
                      ? equipmentLabels.keys.toList()
                      : [for (final k in equipmentLabels.keys) if (_items.contains(k)) k],
                  'notes': notes.isEmpty ? null : notes,
                },
              });
            },
      children: [
        _Pills(field: 'places', options: placeLabels, chosen: _places, onTap: (v) => _toggle(_places, v)),
        if (!gym) ...[
          const SizedBox(height: 20),
          _FieldLabel(_v(widget.self, 'Qué tienes', 'Qué tiene')),
          _Pills(field: 'items', options: equipmentLabels, chosen: _items, onTap: (v) => _toggle(_items, v)),
        ],
        const SizedBox(height: 20),
        const _FieldLabel('Detalle (opcional)'),
        _TextBox(
          fieldKey: const Key('ficha-input-equipment-notes'),
          controller: _notes,
          maxLength: 200,
          hint: 'Mancuernas de 4 kg y una banda elástica',
        ),
      ],
    );
  }
}

class _TimeSheet extends StatefulWidget {
  const _TimeSheet({required this.profile, this.self = true});
  final ClientProfile profile;
  final bool self;

  @override
  State<_TimeSheet> createState() => _TimeSheetState();
}

class _TimeSheetState extends State<_TimeSheet> {
  late int? _days = widget.profile.daysPerWeek;
  late int? _minutes = widget.profile.sessionMinutes;

  @override
  Widget build(BuildContext context) {
    final p = widget.profile;
    final changed = _days != p.daysPerWeek || _minutes != p.sessionMinutes;
    return _Sheet(
      title: '¿Cuántos días y cuánto tiempo?',
      onSave: !changed
          ? null
          : () => Navigator.pop(context, {
              if (_days != p.daysPerWeek) 'daysPerWeek': _days,
              if (_minutes != p.sessionMinutes) 'sessionMinutes': _minutes,
            }),
      children: [
        const _FieldLabel('Días por semana'),
        _Pills(
          field: 'days',
          options: {for (var d = 1; d <= 7; d++) '$d': '$d'},
          chosen: {if (_days != null) '$_days'},
          onTap: (v) => setState(() => _days = int.parse(v)),
        ),
        const SizedBox(height: 20),
        const _FieldLabel('Tiempo por sesión'),
        _Pills(
          field: 'minutes',
          options: {for (final m in minuteOptions) '$m': '$m min'},
          chosen: {if (_minutes != null) '$_minutes'},
          onTap: (v) => setState(() => _minutes = int.parse(v)),
        ),
      ],
    );
  }
}

class _AllergySheet extends StatefulWidget {
  const _AllergySheet({required this.profile, this.self = true});
  final ClientProfile profile;
  final bool self;

  @override
  State<_AllergySheet> createState() => _AllergySheetState();
}

class _AllergySheetState extends State<_AllergySheet> {
  late final _chosen = {...widget.profile.allergies};

  @override
  Widget build(BuildContext context) => _Sheet(
    title: '¿Alguna alergia o intolerancia?',
    hint: 'La dieta nunca las incluye.',
    onSave: () => Navigator.pop(context, {
      'allergies': [for (final k in allergyLabels.keys) if (_chosen.contains(k)) k],
    }),
    children: [
      _Pills(
        field: 'allergies',
        options: {'ninguna': 'Ninguna', ...allergyLabels},
        chosen: _chosen.isEmpty ? {'ninguna'} : _chosen,
        onTap: (v) => setState(() {
          if (v == 'ninguna') {
            _chosen.clear();
          } else if (!_chosen.remove(v)) {
            _chosen.add(v);
          }
        }),
      ),
    ],
  );
}

class _FoodSheet extends StatefulWidget {
  const _FoodSheet({required this.profile, this.self = true});
  final ClientProfile profile;
  final bool self;

  @override
  State<_FoodSheet> createState() => _FoodSheetState();
}

class _FoodSheetState extends State<_FoodSheet> {
  late final _styles = {...widget.profile.foodStyle};
  late final _dislikes = TextEditingController(text: widget.profile.foodDislikes.join(', '));

  @override
  void dispose() {
    _dislikes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _Sheet(
    title: _v(widget.self, '¿Cómo comes?', '¿Cómo come?'),
    onSave: () {
      final dislikes = [
        for (final x in _dislikes.text.split(','))
          if (x.trim().isNotEmpty) x.trim(),
      ];
      Navigator.pop(context, {
        'foodStyle': [for (final k in foodStyleLabels.keys) if (_styles.contains(k)) k],
        'foodDislikes': dislikes.take(20).toList(),
      });
    },
    children: [
      _FieldLabel(_v(widget.self, 'Prefieres', 'Prefiere')),
      _Pills(
        field: 'foodStyle',
        options: foodStyleLabels,
        chosen: _styles,
        onTap: (v) => setState(() => _styles.contains(v) ? _styles.remove(v) : _styles.add(v)),
      ),
      const SizedBox(height: 20),
      _FieldLabel(_v(widget.self, 'No te gusta', 'No le gusta')),
      _TextBox(fieldKey: const Key('ficha-input-dislikes'), controller: _dislikes, hint: 'hígado, olluco (sepáralos con comas)'),
    ],
  );
}

class _BodySheet extends StatefulWidget {
  const _BodySheet({required this.profile, this.self = true});
  final ClientProfile profile;
  final bool self;

  @override
  State<_BodySheet> createState() => _BodySheetState();
}

class _BodySheetState extends State<_BodySheet> {
  late final _height = TextEditingController(text: widget.profile.heightCm == null ? '' : _num(widget.profile.heightCm!));
  late final _weight = TextEditingController(text: widget.profile.weightKg == null ? '' : _num(widget.profile.weightKg!));
  late String? _birth = widget.profile.birthDate;
  late String? _sex = widget.profile.sex;
  String? _error;

  @override
  void dispose() {
    _height.dispose();
    _weight.dispose();
    super.dispose();
  }

  void _submit() {
    final p = widget.profile;
    final h = _height.text.trim();
    final w = _weight.text.trim();
    final height = h.isEmpty ? null : _parseNum(h);
    final weight = w.isEmpty ? null : _parseNum(w);
    if (h.isNotEmpty && (height == null || height < 100 || height > 250)) {
      setState(() => _error = 'La talla va entre 100 y 250 cm.');
      return;
    }
    if (w.isNotEmpty && (weight == null || weight < 25 || weight > 300)) {
      setState(() => _error = 'El peso va entre 25 y 300 kg.');
      return;
    }
    Navigator.pop(context, {
      if (height != p.heightCm) 'heightCm': height,
      if (weight != p.weightKg) 'weightKg': weight,
      if (_birth != p.birthDate) 'birthDate': _birth,
      if (_sex != p.sex) 'sex': _sex,
    });
  }

  Future<void> _pickDate() async {
    final now = clock.now();
    final last = DateTime(now.year - 13, now.month, now.day);
    var initial = DateTime.tryParse(_birth ?? '') ?? DateTime(now.year - 30);
    if (initial.isAfter(last)) initial = last;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(now.year - 100),
      lastDate: last,
      initialEntryMode: DatePickerEntryMode.input,
      helpText: 'Fecha de nacimiento',
    );
    if (picked != null && mounted) setState(() => _birth = _iso(picked));
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return _Sheet(
      title: _v(widget.self, 'Tu cuerpo', 'Su cuerpo'),
      hint: 'Con esto se calculan las calorías.',
      onSave: _submit,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const _FieldLabel('Talla'),
                  _TextBox(fieldKey: const Key('ficha-input-height'), controller: _height, number: true, suffix: 'cm'),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const _FieldLabel('Peso'),
                  _TextBox(
                    fieldKey: const Key('ficha-input-weight'),
                    controller: _weight,
                    number: true,
                    suffix: 'kg',
                    hint: widget.profile.lastWeightKg == null ? null : _num(widget.profile.lastWeightKg!),
                  ),
                ],
              ),
            ),
          ],
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(_error!, key: const Key('ficha-body-error'), style: TextStyle(fontWeight: FontWeight.w700, color: RcClaro.errorTexto)),
          ),
        const SizedBox(height: 18),
        const _FieldLabel('Fecha de nacimiento'),
        Material(
          color: g.card,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: g.border)),
          child: InkWell(
            key: const Key('ficha-input-birth'),
            borderRadius: BorderRadius.circular(16),
            onTap: _pickDate,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
              child: Row(
                children: [
                  Icon(Icons.cake_outlined, color: g.mutedForeground),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      _birth == null ? 'Elegir fecha' : _longDate(_birth!),
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: _birth == null ? FontWeight.w500 : FontWeight.w700,
                        color: _birth == null ? g.mutedForeground : g.foreground,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 18),
        const _FieldLabel('Sexo'),
        _Pills(field: 'sex', options: sexLabels, chosen: {?_sex}, onTap: (v) => setState(() => _sex = v)),
      ],
    );
  }
}

/// Agregar una molestia (sin [injury]) o corregirla: su descripción, darla por resuelta o, si ya
/// estaba resuelta, decir que volvió.
class _InjurySheet extends StatefulWidget {
  const _InjurySheet({this.injury, this.locked = false, this.self = true});
  final Injury? injury;
  final bool self;

  /// La confirmó su profesional: la persona corrige el texto, pero no la da por resuelta.
  final bool locked;

  @override
  State<_InjurySheet> createState() => _InjurySheetState();
}

class _InjurySheetState extends State<_InjurySheet> {
  String? _joint;
  String? _side;
  late final _text = TextEditingController(text: widget.injury?.description ?? '');

  @override
  void initState() {
    super.initState();
    _text.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  bool get _sided => _joint != null && !const {'espalda_baja', 'cuello', 'otra'}.contains(_joint);

  @override
  Widget build(BuildContext context) {
    final i = widget.injury;
    final text = _text.text.trim();
    if (i == null) {
      return _Sheet(
        title: 'Agregar una molestia',
        hint: 'Se evitan los ejercicios que la carguen.',
        saveLabel: 'Agregar',
        onSave: _joint == null || text.isEmpty
            ? null
            : () => Navigator.pop(context, (joint: _joint!, side: _sided ? _side : null, description: text)),
        children: [
          const _FieldLabel('¿Dónde?'),
          _Pills(
            field: 'joint',
            options: jointLabels,
            chosen: {?_joint},
            onTap: (v) => setState(() => _joint = v),
          ),
          if (_sided) ...[
            const SizedBox(height: 18),
            const _FieldLabel('¿De qué lado?'),
            _Pills(
              field: 'side',
              options: const {'izquierda': 'Izquierda', 'derecha': 'Derecha', 'ambas': 'Ambos'},
              chosen: {?_side},
              onTap: (v) => setState(() => _side = _side == v ? null : v),
            ),
          ],
          const SizedBox(height: 18),
          _FieldLabel(_v(widget.self, '¿Qué sientes?', '¿Qué siente?')),
          _TextBox(
            fieldKey: const Key('ficha-input-injury'),
            controller: _text,
            maxLength: 300,
            multiline: true,
            hint: 'Por ejemplo: me duele al bajar escaleras',
          ),
        ],
      );
    }
    final changed = text.isNotEmpty && text != i.description;
    final g = context.grays;
    return _Sheet(
      title: i.title,
      hint: widget.locked ? 'La confirmó ${i.confirmedBy}. Si ya no te molesta, cuéntaselo por mensajes.' : null,
      onSave: changed ? () => Navigator.pop(context, (status: null, description: text)) : null,
      children: [
        _TextBox(fieldKey: const Key('ficha-input-injury'), controller: _text, maxLength: 300, multiline: true),
        const SizedBox(height: 14),
        if (i.active && !widget.locked)
          BrandButton(
            key: const Key('ficha-injury-resolve'),
            label: _v(widget.self, 'Ya no me molesta', 'Ya no le molesta'),
            icon: Icons.check_circle_outline_rounded,
            secondary: true,
            height: 48,
            onTap: () => Navigator.pop(context, (status: 'resuelta', description: changed ? text : null)),
          ),
        if (!i.active)
          BrandButton(
            key: const Key('ficha-injury-reopen'),
            label: 'Volvió a molestar',
            icon: Icons.replay_rounded,
            secondary: true,
            height: 48,
            onTap: () => Navigator.pop(context, (status: 'activa', description: changed ? text : null)),
          ),
        if (i.active && widget.locked)
          Row(
            children: [
              Icon(Icons.lock_outline_rounded, size: 18, color: g.mutedForeground),
              const SizedBox(width: 8),
              Expanded(child: Muted('Solo tu profesional la da por resuelta.', size: 13.5)),
            ],
          ),
      ],
    );
  }
}
