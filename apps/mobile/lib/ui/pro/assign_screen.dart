import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import '../../pro/models.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import 'home.dart' show proHomeProvider;
import 'pro_common.dart';

/// Asignar: desde cuándo, la nota que leerá el cliente (la redacta la IA, se puede editar) y
/// deslizar. Solo aquí el plan le llega al cliente.
class AssignScreen extends ConsumerStatefulWidget {
  const AssignScreen({super.key, required this.draft});
  final Draft draft;

  @override
  ConsumerState<AssignScreen> createState() => _AssignScreenState();
}

enum _When { monday, tomorrow, pick }

class _AssignScreenState extends ConsumerState<AssignScreen> {
  final _note = TextEditingController();
  bool _noteReady = false;
  _When _when = _When.monday;
  DateTime? _picked;
  bool _busy = false;
  bool _done = false;

  late final DateTime _today = DateUtils.dateOnly(clock.now());
  /// El próximo lunes (si hoy es lunes, el de la semana que viene).
  DateTime get _monday {
    final d = (8 - _today.weekday) % 7;
    return _today.add(Duration(days: d == 0 ? 7 : d));
  }

  DateTime get _start => switch (_when) {
    _When.monday => _monday,
    _When.tomorrow => _today.add(const Duration(days: 1)),
    _When.pick => _picked ?? _monday,
  };

  String get _first => widget.draft.clientName.split(' ').first;

  @override
  void initState() {
    super.initState();
    ref.read(servicesProvider).ai.note(widget.draft).then((t) {
      if (!mounted) return;
      setState(() {
        _note.text = t;
        _noteReady = true;
      });
    });
  }

  @override
  void dispose() {
    _note.dispose();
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
    setState(() => _busy = true);
    try {
      await ref.read(servicesProvider).ai.assign(widget.draft, start: _start, note: _note.text.trim());
      if (!mounted) return;
      ref.invalidate(proHomeProvider);
      setState(() => _done = true);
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
    if (_done) return _Done(draft: widget.draft, start: _day(_start));
    final v = widget.draft.current;
    final diet = widget.draft.kind == DraftKind.diet;
    final rows = v.rows.length;
    final detail = diet
        ? '${v.sections.length} comidas · ${v.totals?.kcal ?? ''} kcal al día'
        : '$rows ejercicios · ${v.sections.length} días · ${v.sections.first.trailing ?? ''}';
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: ProAppBar(title: 'Asignar a $_first'),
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
              Muted('Le llegará un aviso al asignarla.', size: 14),
            ],
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 14),
          child: SwipeToConfirm(label: 'Desliza para asignar', busy: _busy || !_noteReady, onConfirm: _assign),
        ),
      ),
    );
  }
}

class _Done extends StatelessWidget {
  const _Done({required this.draft, required this.start});
  final Draft draft;
  final String start;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final first = draft.clientName.split(' ').first;
    final diet = draft.kind == DraftKind.diet;
    return Scaffold(
      body: BrandBackdrop(
        child: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 40, 24, 20),
            child: Column(
              key: const Key('assigned'),
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Spacer(),
                Center(
                  child: Container(
                    width: 84,
                    height: 84,
                    decoration: BoxDecoration(color: b.fill, shape: BoxShape.circle),
                    child: Icon(Icons.check_rounded, size: 46, color: b.fillForeground),
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  '$first ya ${diet ? 'la' : 'lo'} ve.',
                  textAlign: TextAlign.center,
                  style: RcFont.title(32, color: b.grays.foreground),
                ),
                const SizedBox(height: 8),
                Muted(
                  '${draft.current.title} empieza el ${start.toLowerCase()}. Le llegó un aviso con tu nota.',
                  size: 15.5,
                  align: TextAlign.center,
                ),
                const Spacer(),
                BrandButton(key: const Key('assigned-home'), label: 'Volver al inicio', onTap: () => context.go('/pro')),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
