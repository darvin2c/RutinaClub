import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../pro/models.dart';
import '../../pro/repository.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import 'pro_common.dart';

/// Lo que se ve en el hilo, en orden.
sealed class ThreadItem {}

class MineItem extends ThreadItem {
  MineItem(this.text);
  final String text;
}

class AiItem extends ThreadItem {
  AiItem({this.text = '', this.streaming = false, this.facts, this.question});
  String text;
  bool streaming;
  List<String>? facts;
  AiQuestion? question;
  String? answer;
}

/// El borrador fijado: siempre muestra la última versión.
class DraftItem extends ThreadItem {}

/// Se asignó: [start] es el día en que empieza ("lunes 14").
class AssignedItem extends ThreadItem {
  AssignedItem(this.start);
  final String start;
}

class StatusItem extends ThreadItem {
  StatusItem(this.text);
  String text;
}

/// El hilo de trabajo con la IA: pedido → ficha y pregunta → borrador → conversar o tocar filas →
/// asignar. Nada le llega al cliente hasta deslizar en "Asignar".
class ThreadController extends ChangeNotifier {
  ThreadController(this.ai);
  final AiRepository ai;

  final items = <ThreadItem>[];
  ParsedRequest? request;
  Draft? draft;
  bool busy = false;
  String? editing;
  List<String> alternatives = const [];
  bool _disposed = false;

  /// Cuántas filas cambió la última versión (la barra de "Deshacer").
  int get changedCount => draft?.changed.length ?? 0;

  /// La pregunta de la IA aún sin responder.
  AiItem? get _pending {
    for (final i in items.reversed) {
      if (i is AiItem && i.question != null && i.answer == null) return i;
    }
    return null;
  }

  /// Ya se asignó: el cliente lo ve y el borrador no se toca más aquí.
  bool assigned = false;

  bool get ready => draft != null && draft!.current.complete && !busy && !assigned;

  /// Volvió de "Asignar": la tarjeta de asignado y lo que la IA vigila desde ahora.
  void markAssigned(String start) {
    if (assigned) return;
    assigned = true;
    editing = null;
    final diet = draft?.kind == DraftKind.diet;
    items.add(AssignedItem(start));
    items.add(AiItem(
      text: diet
          ? 'Te aviso si no registra sus comidas o si algo no le cae bien.'
          : 'Te aviso si no completa una sesión o si algo le molesta.',
    ));
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  /// Lo que escribe (o dicta, o toca) el profesional.
  Future<void> send(String text) async {
    if (busy) return;
    final q = _pending;
    if (q != null) return answer(q, text);
    items.add(MineItem(text));
    if (draft != null) return _revise(text);
    return _start(text);
  }

  Future<void> _start(String text) async {
    busy = true;
    _notify();
    final parsed = await ai.parse(text);
    if (parsed == null) {
      busy = false;
      items.add(AiItem(text: '¿Para quién es? Escribe su nombre, por ejemplo «Rutina para Sofía, 3 días».'));
      _notify();
      return;
    }
    request = parsed;
    final needs = await ai.context(parsed);
    items.add(AiItem(text: 'Voy a usar esto de su ficha:', facts: needs.facts, question: needs.question));
    busy = false;
    _notify();
    if (needs.question == null) await _generate(null);
  }

  Future<void> answer(AiItem item, String value) async {
    if (busy || item.answer != null) return;
    item.answer = value;
    items.add(MineItem(value));
    _notify();
    await _generate(value);
  }

  Future<void> _generate(String? answer) async {
    final r = request;
    if (r == null) return;
    busy = true;
    final status = StatusItem('Leyendo su ficha');
    items.add(status);
    _notify();
    await for (final e in ai.generate(r, answer: answer)) {
      switch (e) {
        case AiStatus(:final text):
          status.text = text;
        case AiDraft(:final version):
          if (draft == null) {
            draft = Draft(kind: r.kind == DraftKind.diet ? DraftKind.diet : DraftKind.routine, clientName: r.clientName, versions: [version]);
            items.insert(items.indexOf(status), DraftItem());
          } else {
            // La versión parcial se completa: es la misma versión, no un cambio.
            draft = Draft(kind: draft!.kind, clientName: draft!.clientName, versions: [version]);
          }
        case AiText():
          break;
      }
      _notify();
    }
    items.remove(status);
    busy = false;
    HapticFeedback.lightImpact();
    _notify();
  }

  Future<void> _revise(String text) async {
    final d = draft!;
    busy = true;
    final reply = AiItem(streaming: true);
    items.add(reply);
    _notify();
    await for (final e in ai.revise(d, text)) {
      switch (e) {
        case AiText(:final chunk):
          reply.text += chunk;
        case AiDraft(:final version):
          draft = draft!.push(version);
        case AiStatus():
          break;
      }
      _notify();
    }
    reply.streaming = false;
    busy = false;
    _notify();
  }

  /// Toca una fila: la abre (o cierra) para editarla ahí.
  Future<void> open(String? rowId) async {
    editing = rowId;
    alternatives = const [];
    _notify();
    final d = draft;
    final row = rowId == null ? null : d?.current.row(rowId);
    if (d == null || row == null) return;
    final alts = await ai.alternatives(d, row);
    if (editing == rowId) {
      alternatives = alts;
      _notify();
    }
  }

  void edit(String id, DraftRow row) {
    final d = draft;
    if (d == null) return;
    draft = d.push(d.current.replace(id, (_) => row));
    _notify();
  }

  void undo() {
    final d = draft;
    if (d == null || !d.canUndo) return;
    draft = d.undo();
    _notify();
  }
}

class ThreadScreen extends ConsumerStatefulWidget {
  const ThreadScreen({super.key, required this.request});

  /// El pedido libre con que se abrió (desde Inicio).
  final String request;

  @override
  ConsumerState<ThreadScreen> createState() => _ThreadScreenState();
}

class _ThreadScreenState extends ConsumerState<ThreadScreen> {
  late final ThreadController _c = ThreadController(ref.read(servicesProvider).ai);
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _c.addListener(_changed);
    if (widget.request.trim().isNotEmpty) unawaited(_c.send(widget.request.trim()));
  }

  /// Lo último que se siguió: cuántos elementos había y cuánto texto tenía el último.
  int _seenItems = 0;
  int _seenText = 0;

  /// El borrador: cuando llega, la lista va a su comienzo (título y por qué), no a su final.
  final _draftKey = GlobalKey();

  /// Conversando, el borrador muestra solo lo cambiado hasta que se pide verlo entero.
  bool _showAll = false;
  bool _draftShown = false;

  void _changed() {
    if (!mounted) return;
    setState(() {});
    // Lo nuevo entra por abajo y la lista lo sigue. Tocar, editar o deshacer una fila no mueve la
    // lista: quien edita no pierde su lugar.
    final last = _c.items.lastOrNull;
    final text = last is AiItem ? last.text.length : 0;
    // Solo si llegó algo (quitar el "trabajando…" no cuenta).
    final grew = _c.items.length > _seenItems || text > _seenText;
    _seenItems = _c.items.length;
    _seenText = text;
    if (_c.changedCount == 0) _showAll = false;
    if (!grew) return;
    if (!_draftShown && _c.draft != null) {
      _draftShown = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final ctx = _draftKey.currentContext;
        if (ctx != null) Scrollable.ensureVisible(ctx, duration: const Duration(milliseconds: 380), curve: Curves.easeOutCubic);
      });
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 280), curve: Curves.easeOut);
      }
    });
  }

  @override
  void dispose() {
    _c.removeListener(_changed);
    _c.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _dictate() async {
    final text = await dictate(context, ref.read(servicesProvider).dictation);
    if (text != null && text.trim().isNotEmpty) await _c.send(text.trim());
  }

  /// "Asignar" devuelve el día en que empieza; el hilo sigue con la tarjeta de asignado.
  Future<void> _toAssign() async {
    final start = await context.push<String>('/pro/asignar', extra: _c.draft);
    if (start != null && mounted) _c.markAssigned(start);
  }

  String get _title {
    final r = _c.request;
    if (r == null) return 'Nuevo pedido';
    final first = r.clientName.split(' ').first;
    return r.kind == DraftKind.diet ? 'Dieta para $first' : 'Rutina para $first';
  }

  String get _subtitle {
    if (_c.assigned) return _c.draft?.kind == DraftKind.diet ? 'Asignada' : 'Asignado';
    if (_c.editing != null) return 'Editando en el sitio';
    final d = _c.draft;
    if (d == null) return 'Con la IA · nada se envía sin tu visto bueno';
    if (!d.current.complete) return 'Armando el borrador…';
    // Cuenta versiones, no filas (eso lo dice la barra de cambios).
    if (d.versions.length > 1) return 'Versión ${d.versions.length} del borrador';
    return d.kind == DraftKind.diet ? 'Borrador listo · toca un alimento para cambiarlo' : 'Borrador listo · toca una fila para cambiarla';
  }

  Widget _item(ThreadItem i) => switch (i) {
    MineItem(:final text) => MyBubble(text),
    AiItem() => AiMessage(
      text: i.text.isEmpty && i.streaming ? '' : i.text,
      streaming: i.streaming,
      children: [
        if (i.facts != null) FactChips(i.facts!),
        if (i.question != null) QuestionCard(question: i.question!, answer: i.answer, onAnswer: (v) => _c.answer(i, v)),
      ],
    ),
    DraftItem() => DraftCard(
      key: _draftKey,
      draft: _c.draft!,
      editing: _c.editing,
      alternatives: _c.alternatives,
      onTapRow: _c.ready || _c.editing != null ? _c.open : null,
      onEdit: _c.edit,
      showWhy: _c.draft!.versions.length == 1,
      onlyChanged: !_showAll,
      onShowAll: () => setState(() => _showAll = true),
      assigned: _c.assigned,
    ),
    AssignedItem(:final start) => AssignedCard(clientName: _c.draft!.clientName, title: _c.draft!.current.title, start: start),
    StatusItem(:final text) => WorkingStatus(text),
  };

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final d = _c.draft;
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: ProAppBar(title: _title, subtitle: _subtitle),
      body: Column(
        children: [
          Expanded(
            child: ListView.separated(
              key: const Key('thread'),
              controller: _scroll,
              padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
              itemCount: _c.items.length,
              separatorBuilder: (_, _) => const SizedBox(height: 18),
              itemBuilder: (_, i) => _item(_c.items[i]),
            ),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              color: g.card,
              border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.7))),
            ),
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_c.changedCount > 0 && _c.editing == null && !_c.assigned) ...[
                      ChangeBar(count: _c.changedCount, onUndo: _c.undo),
                      const SizedBox(height: 10),
                    ],
                    ThreadComposer(
                      hint: _c.assigned
                          ? 'Pide algo más…'
                          : d == null
                          ? 'Responde o pide algo…'
                          : (_c.changedCount > 0 ? 'Pide otro cambio…' : 'Pide un cambio…'),
                      enabled: !_c.busy,
                      onSend: _c.send,
                      onMic: _dictate,
                    ),
                    if (_c.ready && _c.editing == null) ...[
                      const SizedBox(height: 10),
                      BrandButton(
                        key: const Key('to-assign'),
                        label: 'Listo para asignar',
                        // Con un cambio a la vista, lo primero es mirarlo (o deshacerlo).
                        secondary: _c.changedCount > 0,
                        onTap: _toAssign,
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
