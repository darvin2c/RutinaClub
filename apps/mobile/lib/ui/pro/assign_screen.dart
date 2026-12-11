import 'package:clock/clock.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart' show ApiException;
import '../../pro/ai_thread.dart' show safetyFromJson, listOfJson;
import '../../pro/models.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import 'home.dart' show proHomeProvider;
import 'pro_common.dart';
import 'thread_screen.dart' show AssignArgs;

/// Asignar: desde cuándo, la nota que leerá el cliente (la redacta la IA, se puede editar) y
/// deslizar. Solo aquí el plan le llega al cliente.
class AssignScreen extends ConsumerStatefulWidget {
  const AssignScreen({super.key, required this.args});
  final AssignArgs args;
  Draft get draft => args.draft;

  @override
  ConsumerState<AssignScreen> createState() => _AssignScreenState();
}

enum _When { today, monday, tomorrow, pick }

class _AssignScreenState extends ConsumerState<AssignScreen> {
  final _note = TextEditingController();
  bool _noteReady = false;
  // Un ajuste vale desde hoy; un plan nuevo empieza el lunes.
  late _When _when = widget.args.adjust ? _When.today : _When.monday;
  DateTime? _picked;
  bool _busy = false;

  /// Lo que la seguridad respondió al asignar (apareció algo nuevo en la ficha).
  List<SafetyNote> _blocked = const [];

  /// Por qué el profesional sigue igual con las advertencias (queda registrado).
  final _reason = TextEditingController();

  List<SafetyNote> get _warnings => _blocked.isNotEmpty ? _blocked : widget.draft.current.warnings;
  bool get _hardBlock => _warnings.any((w) => w.block || !w.overridable);
  List<SafetyNote> get _toAccept => [for (final w in _warnings) if (!w.block && w.overridable) w];
  bool get _ready => !_hardBlock && (_toAccept.isEmpty || _reason.text.trim().length >= 3);

  /// Una por pantalla: si se reintenta, el servidor no asigna dos veces.
  late final String _key = 'asignar-${widget.args.threadId}-${widget.args.version}-${clock.now().microsecondsSinceEpoch}';

  late final DateTime _today = DateUtils.dateOnly(clock.now());
  /// El próximo lunes (si hoy es lunes, el de la semana que viene).
  DateTime get _monday {
    final d = (8 - _today.weekday) % 7;
    return _today.add(Duration(days: d == 0 ? 7 : d));
  }

  DateTime get _start => switch (_when) {
    _When.today => _today,
    _When.monday => _monday,
    _When.tomorrow => _today.add(const Duration(days: 1)),
    _When.pick => _picked ?? _monday,
  };

  String get _first => widget.draft.clientName.split(' ').first;

  @override
  void initState() {
    super.initState();
    ref.read(servicesProvider).ai.note(widget.args.threadId).then(
      (t) {
        if (!mounted) return;
        setState(() {
          _note.text = t;
          _noteReady = true;
        });
      },
      onError: (Object _) {
        // Sin nota de la IA: la escribe el profesional.
        if (mounted) setState(() => _noteReady = true);
      },
    );
  }

  @override
  void dispose() {
    _note.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final d = await showDatePicker(
      context: context,
      firstDate: _today,
      lastDate: _today.add(const Duration(days: 60)),
      initialDate: _picked ?? _monday,
    );
    if (d == null) return;
    setState(() {
      _picked = d;
      _when = _When.pick;
    });
  }

  Future<void> _assign() async {
    final accept = _toAccept;
    setState(() {
      _busy = true;
      _blocked = const [];
    });
    try {
      final ai = ref.read(servicesProvider).ai;
      if (widget.args.draftId case final draftId?) {
        for (final w in accept) {
          await ai.acceptWarning(draftId, w, reason: _reason.text.trim());
        }
      }
      final done = await ai
          .approve(widget.args.threadId, version: widget.args.version, start: _start, note: _note.text.trim(), key: _key);
      if (!mounted) return;
      ref.invalidate(proHomeProvider);
      HapticFeedback.mediumImpact();
      // De vuelta al hilo, que sigue con la tarjeta de asignado (dirección B del prototipo).
      context.pop(done);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      switch (e.reason) {
        case 'SAFETY_BLOCK' || 'NEEDS_OVERRIDE':
          setState(() => _blocked = [for (final w in listOfJson(e.details?['warnings'])) safetyFromJson(w)]);
        case 'VERSION_CHANGED':
          showToast(context, 'El borrador cambió mientras tanto. Míralo antes de asignar.', error: true);
          context.pop();
        default:
          showToast(context, e.message, error: true);
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _busy = false);
      showToast(context, 'No se pudo asignar. Intenta de nuevo.', error: true);
    }
  }

  String _day(DateTime d) {
    final s = DateFormat('EEEE d', 'es_PE').format(d);
    return '${s[0].toUpperCase()}${s.substring(1)}';
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final v = widget.draft.current;
    final diet = widget.draft.kind == DraftKind.diet;
    final rows = v.rows.length;
    final detail = diet
        ? '${v.sections.length} comidas · ${v.totals?.kcal ?? ''} kcal al día'
        : ['$rows ejercicios', '${v.sections.length} días', ?v.sections.first.trailing].join(' · ');
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: ProAppBar(title: widget.args.adjust ? 'Aprobar ajuste para $_first' : 'Asignar a $_first'),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
        children: [
          Surface(
            child: Row(
              children: [
                PersonAvatar(name: widget.draft.clientName, size: 56),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(v.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 2),
                      Muted(detail, size: 14),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SectionLabel('Cuándo'),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (widget.args.adjust)
                Pill(
                  key: const Key('when-today'),
                  label: 'Desde hoy',
                  selected: _when == _When.today,
                  onTap: () => setState(() => _when = _When.today),
                ),
              Pill(
                key: const Key('when-monday'),
                label: _day(_monday),
                selected: _when == _When.monday,
                onTap: () => setState(() => _when = _When.monday),
              ),
              Pill(
                key: const Key('when-tomorrow'),
                label: 'Mañana',
                selected: _when == _When.tomorrow,
                onTap: () => setState(() => _when = _When.tomorrow),
              ),
              Pill(
                key: const Key('when-pick'),
                label: _when == _When.pick && _picked != null ? _day(_picked!) : 'Elegir fecha',
                selected: _when == _When.pick,
                onTap: _pick,
              ),
            ],
          ),
          SectionLabel('Lo que leerá $_first'),
          Surface(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Eyebrow('Redactado por la IA · puedes editarlo', dot: true),
                const SizedBox(height: 10),
                if (!_noteReady)
                  const SkeletonRows(rows: 3)
                else
                  TextField(
                    key: const Key('assign-note'),
                    controller: _note,
                    maxLines: null,
                    maxLength: 600,
                    style: const TextStyle(fontSize: 15.5, height: 1.45),
                    decoration: const InputDecoration(
                      border: InputBorder.none,
                      enabledBorder: InputBorder.none,
                      focusedBorder: InputBorder.none,
                      filled: false,
                      isCollapsed: true,
                      // Sin el relleno del tema: el texto alinea con la etiqueta de la IA.
                      contentPadding: EdgeInsets.zero,
                      counterText: '',
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Icon(Icons.notifications_none_rounded, size: 18, color: g.mutedForeground),
              const SizedBox(width: 8),
              Expanded(child: Muted(widget.args.adjust ? 'Le llegará un aviso al aprobarlo.' : 'Le llegará un aviso al asignarla.', size: 14)),
            ],
          ),
          // Lo que la seguridad advierte de esta versión, y lo que bloquea si apareció al asignar.
          if (_blocked.isNotEmpty || widget.draft.current.warnings.isNotEmpty) ...[
            const SizedBox(height: 16),
            SectionLabel(_hardBlock ? 'No se puede asignar así' : 'Antes de ${widget.args.adjust ? 'aprobar' : 'asignar'}'),
            SafetyList(_warnings, key: const Key('assign-safety')),
            const SizedBox(height: 10),
            if (_hardBlock)
              Muted('Vuelve al hilo y pídele a la IA que lo cambie, o corrige la ficha.', size: 14)
            else ...[
              TextField(
                key: const Key('assign-reason'),
                controller: _reason,
                maxLength: 300,
                minLines: 1,
                maxLines: 3,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText: _toAccept.length == 1 ? '¿Por qué sigues igual?' : '¿Por qué sigues igual con estas advertencias?',
                  hintText: 'Ej.: ya domina la técnica, lo vimos en el gimnasio',
                  counterText: '',
                ),
              ),
              const SizedBox(height: 6),
              Muted('Queda registrado con tu nombre.', size: 13),
            ],
          ],
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 14),
          child: SwipeToConfirm(
            label: widget.args.adjust ? 'Desliza para aprobar' : 'Desliza para asignar',
            busy: _busy || !_noteReady,
            enabled: _ready,
            onConfirm: _assign,
          ),
        ),
      ),
    );
  }
}
