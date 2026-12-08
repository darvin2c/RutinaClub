import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../models/org.dart';
import '../../models/tracking.dart';
import '../../state/data.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../shell.dart';

/// El hilo con el equipo. Mientras está abierto pide lo nuevo cada 15 s (sin websockets).
class MessagesTab extends ConsumerStatefulWidget {
  const MessagesTab({super.key, this.pollEvery = const Duration(seconds: 15)});
  final Duration pollEvery;

  @override
  ConsumerState<MessagesTab> createState() => _MessagesTabState();
}

class _MessagesTabState extends ConsumerState<MessagesTab> {
  final List<Message> _messages = [];
  final _text = TextEditingController();
  final _scroll = ScrollController();
  Timer? _poll;
  bool _loading = true;
  bool _sending = false;
  String? _error;
  String? _orgId;

  @override
  void initState() {
    super.initState();
    _poll = Timer.periodic(widget.pollEvery, (_) => _fetch(incremental: true));
  }

  @override
  void dispose() {
    _poll?.cancel();
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  String? get _clientId => ref.read(meProvider)?.id;

  Future<void> _fetch({bool incremental = false}) async {
    final clientId = _clientId;
    if (clientId == null) return;
    final after = incremental && _messages.isNotEmpty ? _messages.last.createdAt : null;
    try {
      final list = await ref.read(servicesProvider).tracking.messages(clientId, after: after);
      if (!mounted) return;
      setState(() {
        if (!incremental) _messages.clear();
        final known = _messages.map((m) => m.id).toSet();
        _messages.addAll(list.where((m) => !known.contains(m.id)));
        _messages.sort((a, b) => a.createdAt.compareTo(b.createdAt));
        _loading = false;
        _error = null;
      });
      if (list.isNotEmpty) {
        _toBottom();
        unawaited(ref.read(servicesProvider).tracking.markRead(clientId).catchError((_) {}));
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          if (!incremental) _error = ApiException.from(e).message;
        });
      }
    }
  }

  void _toBottom() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });

  Future<void> _send() async {
    final body = _text.text.trim();
    final clientId = _clientId;
    if (body.isEmpty || clientId == null) return;
    setState(() => _sending = true);
    try {
      final m = await ref.read(servicesProvider).tracking.send(clientId, body);
      _text.clear();
      setState(() {
        if (!_messages.any((x) => x.id == m.id)) _messages.add(m);
      });
      _toBottom();
    } catch (e) {
      if (mounted) context.toast(ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final orgId = ref.watch(activeOrgIdProvider);
    if (orgId != _orgId) {
      _orgId = orgId;
      _loading = true;
      _messages.clear();
      Future.microtask(_fetch);
    }
    final me = ref.watch(meProvider);
    final team = ref.watch(teamProvider).value;
    final g = context.grays;
    final b = context.brand;
    return Column(
      children: [
        const TopBar(),
        Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 4),
          child: Row(
            children: [
              const Expanded(child: Text('Mensajes', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.4))),
              for (final s in team?.withPhone.take(1) ?? const <StaffRef>[])
                OutlinedButton.icon(
                  key: const Key('whatsapp'),
                  style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40)),
                  onPressed: () => _whatsapp(context, s),
                  icon: const Icon(Icons.chat_rounded, size: 18),
                  label: Text('WhatsApp ${s.name.split(' ').first}'),
                ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? ErrorBox(error: ApiException('error', _error!), onRetry: _fetch)
                  : _messages.isEmpty
                      ? const Center(child: Muted('Escribe a tu equipo: tu entrenador o nutricionista te responderá aquí.', align: TextAlign.center))
                      : ListView.builder(
                          controller: _scroll,
                          padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                          itemCount: _messages.length,
                          itemBuilder: (context, i) {
                            final m = _messages[i];
                            final mine = m.authorId == me?.id;
                            final showName = !mine && (i == 0 || _messages[i - 1].authorId != m.authorId);
                            return Align(
                              alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                              child: ConstrainedBox(
                                constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.78),
                                child: Container(
                                  margin: const EdgeInsets.symmetric(vertical: 3),
                                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
                                  decoration: BoxDecoration(
                                    color: mine ? b.fill : g.card,
                                    border: mine ? null : Border.all(color: g.border),
                                    borderRadius: BorderRadius.circular(16),
                                  ),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      if (showName)
                                        Text(m.authorName, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                                      Text(m.body, style: TextStyle(color: mine ? b.fillForeground : g.foreground, height: 1.3)),
                                      const SizedBox(height: 2),
                                      Text(
                                        _when(m.createdAt),
                                        style: TextStyle(fontSize: 10, color: mine ? b.fillForeground.withValues(alpha: 0.75) : g.mutedForeground),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const Key('message-input'),
                    controller: _text,
                    minLines: 1,
                    maxLines: 4,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: const InputDecoration(hintText: 'Escribe un mensaje'),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  key: const Key('message-send'),
                  tooltip: 'Enviar',
                  onPressed: _sending ? null : _send,
                  icon: const Icon(Icons.send_rounded),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  static String _when(String iso) {
    final d = DateTime.tryParse(iso)?.toLocal();
    if (d == null) return '';
    final now = DateTime.now();
    final sameDay = d.year == now.year && d.month == now.month && d.day == now.day;
    return sameDay ? timeOf(d) : '${shortDate(iso.substring(0, 10))} · ${timeOf(d)}';
  }

  Future<void> _whatsapp(BuildContext context, StaffRef s) async {
    final digits = (s.phone ?? '').replaceAll(RegExp(r'[^0-9]'), '');
    final uri = Uri.parse('https://wa.me/$digits');
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) context.toast('No se pudo abrir WhatsApp.', error: true);
  }
}
