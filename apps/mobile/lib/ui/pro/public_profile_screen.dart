import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../catalog/districts.dart';
import '../../catalog/models.dart';
import '../../core/api/api_client.dart';
import '../../models/org.dart';
import '../../state/catalog.dart';
import '../../state/mode.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../catalog/catalog_common.dart';
import '../catalog/profile_screen.dart' show ReviewTile, reportReview;
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import '../profile/profile_screen.dart' show SettingsGroup, SettingsRow;
import 'pro_common.dart';

/// Su perfil en el catálogo (opt-in, §9.1): quién es, con qué trabaja, dónde entra quien la
/// contrata y sus reseñas, que puede responder. Sin precio: la tarifa la acuerdan entre ellos.
class PublicProfileScreen extends ConsumerWidget {
  const PublicProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(myProProfileProvider);
    return Scaffold(
      backgroundColor: context.grays.canvas,
      appBar: const ProAppBar(title: 'Tu perfil público', subtitle: 'Cómo te ven en el catálogo'),
      body: AsyncBody<ProProfile?>(
        value: profile,
        onRetry: () => ref.invalidate(myProProfileProvider),
        loading: const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 5)),
        builder: (p) => _Editor(initial: p),
      ),
    );
  }
}

class _Editor extends ConsumerStatefulWidget {
  const _Editor({required this.initial});
  final ProProfile? initial;

  @override
  ConsumerState<_Editor> createState() => _EditorState();
}

class _EditorState extends ConsumerState<_Editor> {
  late final ProProfile? p = widget.initial;
  late final _name = TextEditingController(text: p?.card.displayName ?? ref.read(meProvider)?.name ?? '');
  late final _headline = TextEditingController(text: p?.card.headline ?? '');
  late final _title = TextEditingController(text: p?.card.title ?? '');
  late final _bio = TextEditingController(text: p?.bio ?? '');
  late var _visible = p?.visible ?? true;
  late var _accepts = p?.acceptsClients ?? true;
  late final _disciplines = {...?p?.disciplines};
  late final _specialties = {...?p?.card.specialties};
  late final _goals = {...?p?.goals};
  late final _languages = {for (final l in p?.languages ?? const ['es']) languageCode(l)};
  late final _modality = {...?p?.card.modality};
  late final _districts = [...?p?.card.districts];
  late String? _hireOrg = p?.hireOrgId;
  var _saving = false;

  @override
  void initState() {
    super.initState();
    final m = ref.read(activeMembershipProvider);
    if (_disciplines.isEmpty) _disciplines.addAll(m?.disciplines ?? const []);
    _hireOrg ??= _hireOptions().firstOrNull?.org.id;
  }

  @override
  void dispose() {
    _name.dispose();
    _headline.dispose();
    _title.dispose();
    _bio.dispose();
    super.dispose();
  }

  /// Dónde puede entrar quien la contrata: su espacio independiente o un gym donde trabaja.
  List<Membership> _hireOptions() => [
    for (final m in ref.read(sessionProvider).memberships)
      if (m.isStaff && !m.inactive && ((m.org.kind == 'trainer' && m.role == Role.owner) || m.org.kind == 'gym')) m,
  ];

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      showToast(context, 'Escribe tu nombre como quieres que te vean.', error: true);
      return;
    }
    if (_visible && _modality.contains('presencial') && _districts.isEmpty) {
      showToast(context, 'Elige al menos un distrito donde atiendes en persona.', error: true);
      return;
    }
    setState(() => _saving = true);
    final base = p?.card;
    final next = ProProfile(
      card: ProCard(
        userId: base?.userId ?? '',
        displayName: _name.text.trim(),
        initials: base?.initials ?? '',
        color: base?.color ?? '#FF5A1F',
        headline: _headline.text.trim(),
        title: _title.text.trim().isEmpty ? null : _title.text.trim(),
        specialties: _specialties.toList(),
        modality: _modality.toList(),
        districts: _districts,
      ),
      visible: _visible,
      disciplines: _disciplines.toList(),
      bio: _bio.text.trim(),
      goals: _goals.toList(),
      languages: _languages.isEmpty ? const ['es'] : [for (final k in languageLabels.keys) if (_languages.contains(k)) k, for (final l in _languages) if (!languageLabels.containsKey(l)) l],
      acceptsClients: _accepts,
      hireOrgId: _hireOrg,
    );
    try {
      await ref.read(servicesProvider).catalog.saveProfile(next);
      ref.invalidate(myProProfileProvider);
      if (mounted) showToast(context, _visible ? 'Listo: así te ven en el catálogo.' : 'Guardado. No apareces en el catálogo.');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _pickDistricts() async {
    final picked = await showGlassSheet<List<String>>(context, builder: (_) => Padding(padding: sheetPadding, child: _DistrictSheet(initial: _districts)));
    if (picked != null && mounted) {
      setState(
        () => _districts
          ..clear()
          ..addAll(picked),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final options = _hireOptions();
    final saved = widget.initial;
    return ListView(
      key: const Key('public-profile'),
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
      children: [
        SettingsGroup(
          children: [
            _SwitchRow(
              key: const Key('pp-visible'),
              title: 'Aparecer en el catálogo',
              subtitle: 'Te encuentran quienes entrenan por su cuenta',
              value: _visible,
              onChanged: (v) => setState(() => _visible = v),
            ),
            _SwitchRow(
              key: const Key('pp-accepts'),
              title: 'Recibo clientes nuevos',
              subtitle: 'Si lo apagas, no sales en las búsquedas',
              value: _accepts,
              onChanged: (v) => setState(() => _accepts = v),
            ),
          ],
        ),
        const SectionLabel('Quién eres'),
        _Field(key: const Key('pp-name'), label: 'Nombre', controller: _name, max: 60),
        const SizedBox(height: 12),
        // Su oficio, como quiere que lo lean: va junto a su nombre en el catálogo.
        _Field(key: const Key('pp-title'), label: 'Tu oficio', hint: 'Entrenadora, nutricionista…', controller: _title, max: 40),
        const SizedBox(height: 8),
        ListenableBuilder(
          listenable: _title,
          builder: (context, _) => Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final t in titleSuggestions)
                if (_title.text.trim() != t)
                  ActionChip(
                    key: Key('pp-title-$t'),
                    label: Text(t),
                    onPressed: () => _title.value = TextEditingValue(text: t, selection: TextSelection.collapsed(offset: t.length)),
                  ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _Field(
          key: const Key('pp-headline'),
          label: 'En una línea',
          hint: 'Vuelve a entrenar sin dolor de rodilla',
          controller: _headline,
          max: 80,
        ),
        const SizedBox(height: 12),
        _Field(
          key: const Key('pp-bio'),
          label: 'Tu especialidad',
          hint: 'Con quién trabajas mejor y cómo.',
          controller: _bio,
          max: 600,
          lines: 4,
        ),
        const SectionLabel('Qué haces'),
        _Multi(
          options: disciplineLabels.keys.toList(),
          label: (d) => disciplineLabels[d] ?? d,
          selected: _disciplines,
          onToggle: (d) => setState(() => _disciplines.contains(d) ? _disciplines.remove(d) : _disciplines.add(d)),
        ),
        const SizedBox(height: 14),
        const Muted('Especialidades', size: 14),
        const SizedBox(height: 8),
        _Multi(
          options: specialtyLabels.keys.toList(),
          label: specialtyLabel,
          selected: _specialties,
          onToggle: (s) => setState(() => _specialties.contains(s) ? _specialties.remove(s) : _specialties.add(s)),
        ),
        const SizedBox(height: 14),
        const Muted('Objetivos con los que ayudas', size: 14),
        const SizedBox(height: 8),
        _Multi(
          options: goalLabels.keys.toList(),
          label: goalLabel,
          selected: _goals,
          onToggle: (s) => setState(() => _goals.contains(s) ? _goals.remove(s) : _goals.add(s)),
        ),
        const SizedBox(height: 14),
        const Muted('Idiomas en los que atiendes (hasta 5)', size: 14),
        const SizedBox(height: 8),
        _Multi(
          key: const Key('pp-languages'),
          options: [...languageLabels.keys, for (final l in _languages) if (!languageLabels.containsKey(l)) l],
          label: languageLabel,
          selected: _languages,
          onToggle: (l) => setState(() {
            // Al menos uno: el último no se quita.
            if (_languages.contains(l)) {
              if (_languages.length > 1) _languages.remove(l);
            } else if (_languages.length < 5) {
              _languages.add(l);
            } else {
              showToast(context, 'Hasta 5 idiomas: quita uno para sumar otro.');
            }
          }),
        ),
        const SectionLabel('Dónde'),
        _Multi(
          options: const ['presencial', 'online'],
          label: (m) => m == 'presencial' ? 'Presencial' : 'Online',
          selected: _modality,
          onToggle: (m) => setState(() => _modality.contains(m) ? _modality.remove(m) : _modality.add(m)),
        ),
        if (_modality.contains('presencial')) ...[
          const SizedBox(height: 12),
          SettingsGroup(
            children: [
              SettingsRow(
                key: const Key('pp-districts'),
                icon: Icons.place_outlined,
                title: _districts.isEmpty ? 'Elige tus distritos' : _districts.join(', '),
                subtitle: 'Te ordenan por cercanía',
                onTap: _pickDistricts,
              ),
            ],
          ),
        ],
        if (options.length > 1) ...[
          const SectionLabel('Dónde entra quien te contrata'),
          PillChoice<String>(
            options: [for (final m in options) m.org.id],
            selected: _hireOrg,
            label: (id) => options.firstWhere((m) => m.org.id == id).org.name,
            onSelect: (id) => setState(() => _hireOrg = id),
          ),
          const SizedBox(height: 8),
          const Muted('En un gym, lo paga el gym y tiene que haber activado el catálogo.', size: 13.5),
        ],
        const SizedBox(height: 22),
        BrandButton(key: const Key('pp-save'), label: 'Guardar', busy: _saving, onTap: _save),
        if (saved != null && saved.visible && saved.userId.isNotEmpty) ...[
          const SizedBox(height: 8),
          Center(
            child: TextButton(
              key: const Key('pp-preview'),
              onPressed: () => context.push('/profesional/${saved.userId}'),
              child: const Text('Ver cómo te ven'),
            ),
          ),
        ],
        Muted(
          'Tus cifras (reseñas, clientes activos, cuánto tardas en responder y cuánto cumplen tus clientes) las calcula Rutina Club cada noche. Nadie paga por salir primero.',
          size: 13,
        ),
        if (saved != null && saved.userId.isNotEmpty) _MyReviews(userId: saved.userId),
      ],
    );
  }
}

class _SwitchRow extends StatelessWidget {
  const _SwitchRow({super.key, required this.title, required this.subtitle, required this.value, required this.onChanged});
  final String title;
  final String subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => MergeSemantics(
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 10, 10),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                Muted(subtitle, size: 13.5),
              ],
            ),
          ),
          Switch(value: value, onChanged: onChanged),
        ],
      ),
    ),
  );
}

class _Field extends StatelessWidget {
  const _Field({super.key, required this.label, required this.controller, required this.max, this.hint, this.lines = 1});
  final String label;
  final TextEditingController controller;
  final int max;
  final String? hint;
  final int lines;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return TextField(
      controller: controller,
      maxLength: max,
      minLines: lines,
      maxLines: lines == 1 ? 1 : lines + 3,
      textCapitalization: TextCapitalization.sentences,
      style: const TextStyle(fontSize: 16),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        counterText: lines > 1 ? null : '',
        filled: true,
        fillColor: g.card,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(18)),
      ),
    );
  }
}

class _Multi extends StatelessWidget {
  const _Multi({super.key, required this.options, required this.label, required this.selected, required this.onToggle});
  final List<String> options;
  final String Function(String) label;
  final Set<String> selected;
  final ValueChanged<String> onToggle;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [
      for (final o in options) Pill(label: label(o), selected: selected.contains(o), onTap: () => onToggle(o)),
    ],
  );
}

class _DistrictSheet extends StatefulWidget {
  const _DistrictSheet({required this.initial});
  final List<String> initial;

  @override
  State<_DistrictSheet> createState() => _DistrictSheetState();
}

class _DistrictSheetState extends State<_DistrictSheet> {
  late final _picked = [...widget.initial];

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.7),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('¿Dónde atiendes en persona?', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 12),
        Flexible(
          child: SingleChildScrollView(
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final d in limaDistricts)
                  Pill(
                    label: d,
                    selected: _picked.contains(d),
                    onTap: () => setState(() => _picked.contains(d) ? _picked.remove(d) : _picked.add(d)),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        BrandButton(label: 'Listo', onTap: () => Navigator.of(context).pop(_picked)),
      ],
    ),
  );
}

/// Sus reseñas con "Responder" (una respuesta, editable).
class _MyReviews extends ConsumerWidget {
  const _MyReviews({required this.userId});
  final String userId;

  Future<void> _reply(BuildContext context, WidgetRef ref, Review r) async {
    final text = await showGlassSheet<String>(context, builder: (_) => Padding(padding: sheetPadding, child: _ReplySheet(review: r)));
    if (text == null || text.trim().isEmpty) return;
    try {
      await ref.read(servicesProvider).catalog.reply(r.id, text.trim());
      ref.invalidate(proReviewsProvider(userId));
      if (context.mounted) showToast(context, 'Respuesta publicada.');
    } catch (e) {
      if (context.mounted) showToast(context, ApiException.from(e).message, error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(proReviewsProvider(userId)).value?.items ?? const <Review>[];
    if (list.isEmpty) return const SizedBox.shrink();
    final g = context.grays;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel('Tus reseñas · ${list.length}'),
        Surface(
          padding: const EdgeInsets.fromLTRB(18, 4, 18, 4),
          child: Column(
            children: [
              for (var i = 0; i < list.length; i++) ...[
                if (i > 0) Divider(height: 1, color: g.border.withValues(alpha: 0.7)),
                ReviewTile(
                  review: list[i],
                  // Responder a la izquierda y reportar a la derecha; si no entran, uno bajo el otro.
                  trailing: Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    children: [
                      TextButton(
                        key: Key('reply-${list[i].id}'),
                        onPressed: () => _reply(context, ref, list[i]),
                        child: Text(list[i].reply == null ? 'Responder' : 'Editar respuesta'),
                      ),
                      if (!list[i].held)
                        TextButton.icon(
                          key: Key('review-report-${list[i].id}'),
                          onPressed: () => reportReview(context, ref, list[i]),
                          style: TextButton.styleFrom(foregroundColor: g.mutedForeground),
                          icon: const Icon(Icons.outlined_flag_rounded, size: 18),
                          label: const Text('Reportar', semanticsLabel: 'Reportar esta reseña'),
                        ),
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
}

class _ReplySheet extends StatefulWidget {
  const _ReplySheet({required this.review});
  final Review review;

  @override
  State<_ReplySheet> createState() => _ReplySheetState();
}

class _ReplySheetState extends State<_ReplySheet> {
  late final _text = TextEditingController(text: widget.review.reply?.text ?? '');

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  // Con el teclado y la letra grande no entra entera: se desplaza.
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text('Responder a ${widget.review.author}', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800))),
            Stars(stars: widget.review.stars),
          ],
        ),
        if (widget.review.comment != null) ...[
          const SizedBox(height: 8),
          Text('«${widget.review.comment}»', style: const TextStyle(fontSize: 15, height: 1.4, fontStyle: FontStyle.italic)),
        ],
        const SizedBox(height: 12),
        TextField(
          key: const Key('reply-text'),
          controller: _text,
          autofocus: true,
          minLines: 2,
          maxLines: 5,
          maxLength: 400,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(
            hintText: 'Gracias por…',
            filled: true,
            fillColor: context.grays.card,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(18)),
          ),
        ),
        const SizedBox(height: 6),
        const Muted('La ve cualquiera en tu perfil. Puedes editarla después.', size: 13),
        const SizedBox(height: 12),
        BrandButton(key: const Key('reply-send'), label: 'Publicar respuesta', onTap: () => Navigator.of(context).pop(_text.text)),
      ],
    ),
  );
}
