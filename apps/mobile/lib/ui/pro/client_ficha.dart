import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../data/ficha_api.dart';
import '../../models/client_profile.dart';
import '../../state/services.dart';
import '../common.dart';
import '../ficha/ficha_editar.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart' show Eyebrow;
import '../profile/profile_screen.dart' show SectionLabel;
import 'client_screen.dart' show clientSheetProvider;

/// La ficha de un cliente para su equipo: lo que la IA usa para armar su plan, para leerla y
/// corregirla a mano.
final clientFichaProvider = FutureProvider.autoDispose.family<ClientProfile, String>(
  (ref, id) => ClientFichaApi(ref.watch(servicesProvider).api, id).load(),
);

/// `/pro/cliente/:id/ficha`: la ficha del cliente, editable, y las notas del equipo.
class ClientFichaScreen extends ConsumerWidget {
  const ClientFichaScreen({super.key, required this.clientId, this.name = ''});
  final String clientId;
  final String name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final api = ClientFichaApi(ref.read(servicesProvider).api, clientId);
    final first = name.split(' ').first;
    return FichaEditScreen(
      api: api,
      title: first.isEmpty ? 'Su ficha' : 'Ficha de $first',
      subtitle: 'Lo que usa la IA para armar su plan. Lo que corrijas aquí queda a tu nombre.',
      self: false,
      lockConfirmed: false,
      onSaved: () => ref
        ..invalidate(clientFichaProvider(clientId))
        ..invalidate(clientSheetProvider(clientId)),
      footer: [_TeamNotes(api: api)],
    );
  }
}

/// En la ficha del cliente (Clientes): sus molestias activas a la vista y el acceso a su ficha.
class ClientFichaCard extends ConsumerWidget {
  const ClientFichaCard({super.key, required this.clientId, required this.name});
  final String clientId;
  final String name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = context.grays;
    final b = context.brand;
    final profile = ref.watch(clientFichaProvider(clientId)).value;
    final active = profile?.activeInjuries ?? const <Injury>[];
    return Surface(
      key: const Key('client-ficha'),
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Eyebrow('Su ficha'),
          const SizedBox(height: 8),
          if (profile == null)
            const Muted('…', size: 14)
          else if (active.isEmpty)
            Muted(profile.injuriesAnswered ? 'Sin lesiones ni molestias.' : 'Aún no dijo si tiene alguna lesión.', size: 14.5)
          else
            for (final i in active)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(top: 1),
                      child: Icon(Icons.healing_rounded, size: 18, color: b.softForeground),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(text: i.title, style: const TextStyle(fontWeight: FontWeight.w800)),
                            TextSpan(text: ' · ${i.description}'),
                          ],
                        ),
                        style: TextStyle(fontSize: 14.5, height: 1.35, color: g.foreground),
                      ),
                    ),
                  ],
                ),
              ),
          // Lo que marcó en su filtro de salud: le llegó un aviso si fue algo nuevo.
          if (profile?.parq case final c? when c.flags.isNotEmpty)
            Padding(
              key: const Key('client-ficha-health'),
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 1),
                    child: Icon(Icons.favorite_border_rounded, size: 18, color: b.softForeground),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text.rich(
                      TextSpan(
                        children: [
                          const TextSpan(text: 'Salud', style: TextStyle(fontWeight: FontWeight.w800)),
                          TextSpan(text: ' · Marcó ${parqList(c.flags)}'),
                        ],
                      ),
                      style: TextStyle(fontSize: 14.5, height: 1.35, color: g.foreground),
                    ),
                  ),
                ],
              ),
            ),
          const SizedBox(height: 8),
          BrandButton(
            key: const Key('client-ficha-open'),
            label: 'Ver y corregir su ficha',
            icon: Icons.assignment_ind_outlined,
            secondary: true,
            height: 48,
            onTap: () => context.push(
              '/pro/cliente/${Uri.encodeComponent(clientId)}/ficha?nombre=${Uri.encodeQueryComponent(name)}',
            ),
          ),
        ],
      ),
    );
  }
}

/// Notas internas del equipo sobre el cliente (`PATCH /api/clients/:id` `notes`); el cliente no las ve.
class _TeamNotes extends StatefulWidget {
  const _TeamNotes({required this.api});
  final ClientFichaApi api;

  @override
  State<_TeamNotes> createState() => _TeamNotesState();
}

class _TeamNotesState extends State<_TeamNotes> {
  String? _notes;
  bool _loaded = false;

  @override
  void initState() {
    super.initState();
    widget.api.notes().then((n) {
      if (mounted) {
        setState(() {
          _notes = n;
          _loaded = true;
        });
      }
    }, onError: (_) {
      if (mounted) setState(() => _loaded = true);
    });
  }

  Future<void> _edit() async {
    final text = await showGlassSheet<String>(context, builder: (_) => _NotesSheet(initial: _notes ?? ''));
    if (text == null || !mounted) return;
    try {
      final saved = await widget.api.saveNotes(text.isEmpty ? null : text);
      if (!mounted) return;
      setState(() => _notes = saved);
      showToast(context, 'Nota guardada.');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final empty = _notes == null || _notes!.trim().isEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionLabel('Notas del equipo'),
        Surface(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (!_loaded)
                const Muted('…', size: 14.5)
              else
                Text(
                  empty ? 'Sin notas. Lo que anotes aquí solo lo ve el equipo.' : _notes!,
                  key: const Key('client-notes'),
                  style: TextStyle(fontSize: 15, height: 1.4, color: empty ? g.mutedForeground : g.foreground),
                ),
              const SizedBox(height: 12),
              BrandButton(
                key: const Key('client-notes-edit'),
                label: empty ? 'Agregar una nota' : 'Editar la nota',
                icon: Icons.edit_note_rounded,
                secondary: true,
                height: 48,
                onTap: _loaded ? _edit : null,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _NotesSheet extends StatefulWidget {
  const _NotesSheet({required this.initial});
  final String initial;

  @override
  State<_NotesSheet> createState() => _NotesSheetState();
}

class _NotesSheetState extends State<_NotesSheet> {
  late final _c = TextEditingController(text: widget.initial)..addListener(() => setState(() {}));

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final text = _c.text.trim();
    return SingleChildScrollView(
      padding: sheetPadding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Notas del equipo', style: RcFont.title(24, color: g.foreground)),
          const SizedBox(height: 6),
          const Muted('Horarios, viajes, cómo prefiere que le escriban. El cliente no las ve.', size: 14.5),
          const SizedBox(height: 16),
          TextField(
            key: const Key('client-notes-input'),
            controller: _c,
            autofocus: true,
            minLines: 4,
            maxLines: 8,
            maxLength: 4000,
            textCapitalization: TextCapitalization.sentences,
            decoration: InputDecoration(
              counterText: '',
              filled: true,
              fillColor: g.card,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: g.border)),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(16),
                borderSide: BorderSide(color: g.border),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(16),
                borderSide: BorderSide(color: context.brand.fill, width: 2),
              ),
            ),
          ),
          const SizedBox(height: 18),
          BrandButton(
            key: const Key('client-notes-save'),
            label: 'Guardar',
            icon: Icons.check_rounded,
            onTap: text == widget.initial.trim() ? null : () => Navigator.pop(context, text),
          ),
        ],
      ),
    );
  }
}
