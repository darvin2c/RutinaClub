import 'dart:async';
import 'dart:ui' show ImageFilter;

import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/theme/app_theme.dart' show StatusTones;
import '../../models/org.dart';
import '../../models/tracking.dart';
import '../../state/data.dart';
import '../../state/notifications.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../../state/thread_live.dart';
import '../common.dart';
import '../notifications/notifications_screen.dart' show askPushInContext;
import '../food/nutrition.dart' show EmptyPlate;
import '../food/photo_screen.dart' show pickImageProvider;
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../fx/photo_source.dart';
import '../fx/skeleton.dart';
import '../progress/photo_viewer.dart';
import '../shell.dart';

/// El hilo con el equipo, en vivo (SSE): los mensajes llegan solos, los míos muestran
/// enviando / enviado / visto, se adjuntan hasta 3 fotos y el historial se carga al subir.
/// Si el flujo en vivo se cae, pide lo nuevo cada [pollEvery] hasta que vuelva.
/// El último hilo visto por organización y cliente: al volver a la pestaña se ve al instante.
/// Solo en memoria, y se vacía al cambiar de cuenta.
final threadCacheProvider = Provider<Map<String, ({List<Message> items, String? cursor})>>((ref) {
  ref.watch(meProvider.select((m) => m?.id));
  return {};
});

class MessagesTab extends ConsumerStatefulWidget {
  const MessagesTab({super.key, this.pollEvery = const Duration(seconds: 15)});
  final Duration pollEvery;

  @override
  ConsumerState<MessagesTab> createState() => _MessagesTabState();
}

class _MessagesTabState extends ConsumerState<MessagesTab> with WidgetsBindingObserver {
  /// Del más antiguo al más nuevo.
  final List<Message> _messages = [];
  final _text = TextEditingController();
  final _focus = FocusNode();
  final _scroll = ScrollController();
  final List<UploadImage> _attachments = [];

  /// Ids que llegaron después de la carga inicial: entran con animación.
  final Set<String> _fresh = {};

  /// Hasta cuándo leyó cada persona del equipo (eventos `read`).
  final Map<String, DateTime> _readUpTo = {};

  /// Quiénes leyeron según los eventos `read`, con su cara.
  final Map<String, Reader> _readers = {};

  ThreadLive? _live;
  StreamSubscription<ThreadEvent>? _liveSub;
  StreamSubscription<bool>? _connSub;
  Timer? _poll;
  Timer? _reconnectHint;
  String? _cursor;
  bool _loading = true;
  bool _loadingOlder = false;
  bool _reconnecting = false;
  String? _error;
  String? _key;

  /// El de [threadCacheProvider], tomado al armar (en dispose ya no se puede leer ref).
  Map<String, ({List<Message> items, String? cursor})>? _cache;
  int _unseen = 0;
  int _localSeq = 0;
  bool _atBottom = true;
  bool _visible = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scroll.addListener(_onScroll);
    _text.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _remember();
    WidgetsBinding.instance.removeObserver(this);
    _stopLive();
    _text.dispose();
    _focus.dispose();
    _scroll.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _visible = state == AppLifecycleState.resumed;
    if (_visible) {
      _live?.start();
      _catchUp();
      _markRead();
    } else {
      _reconnectHint?.cancel();
      _reconnecting = false;
      _live?.stop();
    }
  }

  String? get _clientId => ref.read(meProvider)?.id;

  // ── Carga ──────────────────────────────────────────────────────────────

  /// Con [quiet] ya se ve el hilo de la vez anterior: se pone al día por debajo, sin esqueleto.
  Future<void> _load({bool quiet = false}) async {
    final clientId = _clientId;
    if (clientId == null) return;
    final key = _key;
    if (!quiet) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final page = await ref.read(servicesProvider).tracking.messagesPage(clientId);
      if (!mounted || key != _key) return;
      setState(() {
        // Lo que se está mandando o falló sigue en su lugar.
        final local = _messages.where((m) => m.pending || m.failed).toList();
        _messages
          ..clear()
          ..addAll(page.items)
          ..addAll(local);
        _sort();
        _cursor = page.next;
        _loading = false;
      });
      _remember();
      _markRead();
      _startLive(clientId);
    } catch (e) {
      if (!mounted || key != _key) return;
      // Sin red con el hilo a la vista: queda lo que había (el aviso de conexión ya lo dice).
      if (quiet) {
        _startLive(clientId);
        return;
      }
      setState(() {
        _loading = false;
        _error = ApiException.from(e).message;
      });
    }
  }

  /// Guarda el hilo para la próxima vez que se abra Mensajes (solo lo que ya está en la API).
  void _remember() {
    final key = _key;
    if (key == null || _loading || _error != null) return;
    _cache?[key] = (
      items: [for (final m in _messages) if (!m.pending && !m.failed && m.localPhotos.isEmpty) m],
      cursor: _cursor,
    );
  }

  Future<void> _loadOlder() async {
    final clientId = _clientId;
    if (_cursor == null || _loadingOlder || clientId == null) return;
    setState(() => _loadingOlder = true);
    try {
      final page = await ref.read(servicesProvider).tracking.messagesPage(clientId, cursor: _cursor);
      if (!mounted) return;
      setState(() {
        _merge(page.items);
        _cursor = page.next;
      });
    } catch (_) {
      // Se reintenta al volver a subir.
    } finally {
      if (mounted) setState(() => _loadingOlder = false);
    }
  }

  /// Lo posterior al último mensaje conocido (al volver a la app o si el flujo en vivo se cayó).
  Future<void> _catchUp() async {
    final clientId = _clientId;
    final last = _messages.lastWhere((m) => !m.pending && !m.failed, orElse: () => _messages.isEmpty ? _none : _messages.last);
    if (clientId == null || _loading || identical(last, _none)) return;
    try {
      final list = await ref.read(servicesProvider).tracking.messages(clientId, after: last.createdAt);
      if (mounted && list.isNotEmpty) _arrived(list);
    } catch (_) {}
  }

  static const _none = Message(id: '', authorId: '', authorName: '', authorRole: Role.client, body: '', createdAt: '');

  void _onScroll() {
    // Lista invertida: 0 es el final del hilo; el máximo, el inicio.
    final p = _scroll.position;
    final atBottom = p.pixels < 80;
    if (atBottom != _atBottom) {
      setState(() {
        _atBottom = atBottom;
        if (atBottom) _unseen = 0;
      });
      if (atBottom) _markRead();
    }
    if (p.pixels > p.maxScrollExtent - 400) _loadOlder();
  }

  void _sort() => _messages.sort((a, b) => a.createdAt.compareTo(b.createdAt));

  void _merge(Iterable<Message> list) {
    for (final m in list) {
      final i = _messages.indexWhere((x) => x.id == m.id);
      if (i >= 0) {
        _messages[i] = m;
      } else {
        _messages.add(m);
      }
    }
    _sort();
  }

  // ── En vivo ────────────────────────────────────────────────────────────

  void _startLive(String clientId) {
    _stopLive();
    final live = ThreadLive(repo: ref.read(servicesProvider).tracking, clientId: clientId);
    _live = live;
    _liveSub = live.events.listen((e) {
      switch (e) {
        case ThreadMessage(:final message):
          _arrived([message]);
        case ThreadReadEvent(:final read):
          final at = DateTime.tryParse(read.lastReadAt);
          if (at != null && read.personId != ref.read(meProvider)?.id) {
            setState(() {
              _readUpTo[read.personId] = at;
              _readers[read.personId] = (id: read.personId, name: read.personName, image: read.personImage);
            });
          }
      }
    });
    var everConnected = false;
    _connSub = live.connection.listen((ok) {
      if (!mounted) return;
      if (ok) {
        _poll?.cancel();
        _poll = null;
        if (everConnected) _catchUp();
        everConnected = true;
      } else {
        _poll ??= Timer.periodic(widget.pollEvery, (_) => _catchUp());
      }
      // El aviso solo si el corte dura: una reconexión rápida no se nota.
      _reconnectHint?.cancel();
      if (ok) {
        if (_reconnecting) setState(() => _reconnecting = false);
      } else if (everConnected && _visible) {
        // Al irse a segundo plano se corta a propósito: eso no es "reconectando".
        _reconnectHint = Timer(const Duration(seconds: 2), () {
          if (mounted && _visible && !(_live?.isConnected ?? true)) setState(() => _reconnecting = true);
        });
      }
    });
    // Mientras no conecta, se pregunta por lo nuevo cada tanto.
    _poll = Timer.periodic(widget.pollEvery, (_) => _catchUp());
    live.start();
  }

  void _stopLive() {
    _reconnectHint?.cancel();
    _poll?.cancel();
    _poll = null;
    _liveSub?.cancel();
    _connSub?.cancel();
    _live?.dispose();
    _live = null;
  }

  void _arrived(List<Message> list) {
    final me = ref.read(meProvider)?.id;
    var fromOthers = 0;
    setState(() {
      for (final m in list) {
        final known = _messages.any((x) => x.id == m.id);
        if (!known) {
          _fresh.add(m.id);
          if (m.authorId != me) fromOthers++;
        }
      }
      _merge(list);
      if (!_atBottom) _unseen += fromOthers;
    });
    if (fromOthers > 0) {
      HapticFeedback.lightImpact();
      if (_atBottom) _markRead();
    }
  }

  void _markRead() {
    final clientId = _clientId;
    if (clientId == null || !_visible || !_atBottom) return;
    unawaited(ref.read(servicesProvider).tracking.markRead(clientId).catchError((_) {}));
    unawaited(ref.read(unreadProvider.notifier).readKind('message', ref.read(activeOrgIdProvider)));
  }

  // ── Envío ──────────────────────────────────────────────────────────────

  Future<void> _send() async {
    final body = _text.text.trim();
    final me = ref.read(meProvider);
    if ((body.isEmpty && _attachments.isEmpty) || me == null) return;
    HapticFeedback.mediumImpact();
    final local = Message(
      id: 'local-${_localSeq++}',
      authorId: me.id,
      authorName: me.name,
      authorRole: Role.client,
      body: body,
      createdAt: DateTime.now().toUtc().toIso8601String(),
      pending: true,
      localPhotos: List.of(_attachments),
    );
    setState(() {
      _fresh.add(local.id);
      _messages.add(local);
      _text.clear();
      _attachments.clear();
    });
    _toBottom();
    await _deliver(local);
  }

  Future<void> _deliver(Message local) async {
    final clientId = _clientId;
    if (clientId == null) return;
    try {
      final m = await ref.read(servicesProvider).tracking.send(clientId, local.body, photos: local.localPhotos);
      if (!mounted) return;
      setState(() {
        _messages.removeWhere((x) => x.id == local.id);
        _merge([m]);
        _fresh.add(m.id);
      });
      // Recién escribió: es el momento de ofrecer avisarle cuando le respondan.
      askPushInContext(
        context,
        reason: 'message',
        title: '¿Te avisamos cuando te respondan?',
        message: 'Te llega un aviso cuando tu entrenador te escriba, aunque la app esté cerrada.',
      ).ignore();
    } catch (e) {
      if (!mounted) return;
      HapticFeedback.heavyImpact();
      setState(() {
        final i = _messages.indexWhere((x) => x.id == local.id);
        if (i >= 0) _messages[i] = local.copyWith(pending: false, failed: true);
      });
    }
  }

  Future<void> _onFailedTap(Message m) async {
    final retry = await showConfirmSheet(
      context,
      title: 'No se envió',
      message: 'Revisa tu conexión e inténtalo de nuevo.',
      confirm: 'Reintentar',
      cancel: 'Eliminar',
      icon: Icons.wifi_off_rounded,
    );
    if (!mounted) return;
    if (retry) {
      setState(() {
        final i = _messages.indexWhere((x) => x.id == m.id);
        if (i >= 0) _messages[i] = m.copyWith(pending: true, failed: false);
      });
      await _deliver(m.copyWith(pending: true, failed: false));
    } else {
      setState(() => _messages.removeWhere((x) => x.id == m.id));
    }
  }

  Future<void> _attach() async {
    if (_attachments.length >= 3) return;
    FocusManager.instance.primaryFocus?.unfocus();
    final source = await showPhotoSourceSheet(context, title: 'Enviar foto', subtitle: 'Hasta 3 por mensaje.');
    if (source == null) return;
    final img = await ref.read(pickImageProvider)(source);
    if (img != null && mounted) {
      HapticFeedback.selectionClick();
      setState(() => _attachments.add(img));
    }
  }

  void _toBottom() => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (!_scroll.hasClients) return;
    if (Motion.reduced(context)) {
      _scroll.jumpTo(0);
    } else {
      _scroll.animateTo(0, duration: const Duration(milliseconds: 420), curve: Curves.easeOutCubic);
    }
  });

  /// Las caras que trae el hilo: autores y quienes leyeron. La cabecera y "Visto por" las usan
  /// (el equipo del cliente llega sin foto).
  Map<String, Reader> _faces() {
    final out = <String, Reader>{};
    void learn(String id, String name, String? image) {
      if (id.isEmpty) return;
      out[id] = (id: id, name: name.isEmpty ? (out[id]?.name ?? '') : name, image: image ?? out[id]?.image);
    }

    for (final m in _messages) {
      learn(m.authorId, m.authorName, m.authorImage);
      for (final r in m.readBy) {
        learn(r.id, r.name, r.image);
      }
    }
    for (final r in _readers.values) {
      learn(r.id, r.name, r.image);
    }
    return out;
  }

  /// Quiénes vieron [m]: los que trae el mensaje y los que leyeron después (eventos `read`).
  List<Reader> _seenBy(Message m, Map<String, Reader> faces) {
    final out = <String, Reader>{for (final r in m.readBy) r.id: faces[r.id] ?? r};
    final at = DateTime.tryParse(m.createdAt);
    if (at != null) {
      for (final e in _readUpTo.entries) {
        if (!e.value.isBefore(at)) out[e.key] ??= faces[e.key] ?? (id: e.key, name: '', image: null);
      }
    }
    return out.values.toList();
  }

  /// "Visto": algún otro lo leyó (en el mensaje o por un evento `read` posterior).
  bool _seen(Message m) {
    if (m.readBy.isNotEmpty) return true;
    final at = DateTime.tryParse(m.createdAt);
    if (at == null) return false;
    return _readUpTo.values.any((r) => !r.isBefore(at));
  }

  @override
  Widget build(BuildContext context) {
    final orgId = ref.watch(activeOrgIdProvider);
    final me = ref.watch(meProvider);
    final key = '$orgId/${me?.id}';
    final cache = ref.watch(threadCacheProvider);
    if (key != _key && me != null) {
      _remember(); // el hilo que se deja, en su caché (la de la cuenta anterior si cambió)
      _cache = cache;
      _key = key;
      _messages.clear();
      _fresh.clear();
      _readUpTo.clear();
      _readers.clear();
      _cursor = null;
      _stopLive();
      // Volver a Mensajes muestra al instante el hilo de la vez anterior (sin esqueleto ni cuadro
      // vacío al cambiar de pestaña) y lo pone al día por debajo.
      final cached = _cache?[key];
      if (cached != null) {
        _messages.addAll(cached.items);
        _cursor = cached.cursor;
        _loading = false;
        _error = null;
      }
      Future.microtask(() => _load(quiet: cached != null));
    }
    final team = ref.watch(teamProvider).value;
    final top = MediaQuery.paddingOf(context).top;
    return BrandBackdrop(
      child: Column(
        children: [
          SizedBox(height: top),
          const TopBar(),
          _Header(team: team, faces: _faces(), reconnecting: _reconnecting, onWhatsapp: (s) => _whatsapp(context, s)),
          Expanded(
            child: Stack(
              children: [
                // Lo que sube se desvanece bajo la cabecera, sin corte en seco.
                Positioned.fill(
                  child: ShaderMask(
                    blendMode: BlendMode.dstIn,
                    shaderCallback: (r) => LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: const [Color(0x00000000), Color(0xff000000)],
                      stops: [0, (28 / r.height).clamp(0.0, 1.0)],
                    ).createShader(r),
                    child: _body(me?.id),
                  ),
                ),
              ],
            ),
          ),
          // Volver al final: franja propia sobre el compositor (la lista se acorta, no tapa
          // burbujas). Un solo control: flecha sola que se vuelve píldora "N nuevos" al llegar algo.
          // La franja entra y sale entera (alto + fundido) con el control tal como estaba: al
          // tocarlo no se vacía antes de irse; el contador vuelve a cero al llegar al final.
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 320),
            switchInCurve: Curves.easeOutCubic,
            switchOutCurve: Curves.easeInCubic,
            transitionBuilder: (child, a) => SizeTransition(
              sizeFactor: a,
              alignment: Alignment.bottomCenter,
              child: FadeTransition(
                opacity: a,
                child: ScaleTransition(scale: Tween(begin: 0.85, end: 1.0).animate(a), child: child),
              ),
            ),
            child: _atBottom || _messages.isEmpty
                ? const SizedBox(key: ValueKey('no-jump'), width: double.infinity)
                : Padding(
                    key: const ValueKey('jump-band'),
                    padding: const EdgeInsets.only(top: 4, bottom: 8),
                    child: Center(
                      child: _JumpPill(key: const Key('jump-bottom'), unseen: _unseen, onTap: _toBottom),
                    ),
                  ),
          ),
          _Composer(
            controller: _text,
            focus: _focus,
            attachments: _attachments,
            enabled: !_loading && _error == null,
            onAttach: _attach,
            onRemove: (i) => setState(() => _attachments.removeAt(i)),
            onSend: _send,
          ),
        ],
      ),
    );
  }

  Widget _body(String? meId) {
    if (_loading) return const _ThreadSkeleton();
    if (_error != null) {
      return Padding(
        padding: const EdgeInsets.all(20),
        child: ErrorBox(error: ApiException('error', _error!), onRetry: _load),
      );
    }
    if (_messages.isEmpty) {
      return _EmptyThread(
        onSuggestion: (t) {
          _text.text = t;
          _text.selection = TextSelection.collapsed(offset: t.length);
          _focus.requestFocus();
        },
      );
    }
    final items = _buildItems(meId);
    return ListView.builder(
      key: const Key('message-list'),
      controller: _scroll,
      reverse: true,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
      itemCount: items.length + 1,
      itemBuilder: (context, i) {
        if (i == items.length) {
          // El inicio del hilo (arriba): cargando lo anterior o el principio de la conversación.
          return Padding(
            padding: const EdgeInsets.only(top: 6, bottom: 14),
            child: Center(
              child: _cursor != null
                  ? SizedBox(height: 22, child: PulseDots(color: context.grays.mutedForeground))
                  : Muted('Aquí empieza tu conversación con el equipo', size: 12),
            ),
          );
        }
        return items[items.length - 1 - i];
      },
    );
  }

  /// Separadores de día y burbujas agrupadas (mismo autor, menos de 5 min entre sí).
  List<Widget> _buildItems(String? meId) {
    final out = <Widget>[];
    final lastMineIndex = _messages.lastIndexWhere((m) => m.authorId == meId && !m.pending && !m.failed);
    final faces = _faces();
    String? day;
    for (var i = 0; i < _messages.length; i++) {
      final m = _messages[i];
      final at = m.at;
      final d = at == null ? '' : dayKeyOf(at);
      if (d != day) {
        day = d;
        out.add(_DayChip(key: ValueKey('day-$d'), label: d.isEmpty ? '' : friendlyDate(d)));
      }
      final prev = i > 0 ? _messages[i - 1] : null;
      final next = i < _messages.length - 1 ? _messages[i + 1] : null;
      bool joins(Message? a, Message? b) {
        if (a == null || b == null || a.authorId != b.authorId) return false;
        final x = a.at, y = b.at;
        if (x == null || y == null || dayKeyOf(x) != dayKeyOf(y)) return false;
        return y.difference(x).inMinutes.abs() < 5;
      }

      final first = !joins(prev, m);
      final last = !joins(m, next);
      final mine = m.authorId == meId;
      out.add(
        _Bubble(
          key: ValueKey(m.id),
          message: m,
          mine: mine,
          first: first,
          last: last,
          seen: mine && _seen(m),
          showSeenLabel: mine && i == lastMineIndex && _seen(m),
          seenBy: mine && i == lastMineIndex ? _seenBy(m, faces) : const [],
          // Lo que llega en vivo trae al autor sin foto: la que ya conocemos del hilo.
          face: m.authorImage ?? faces[m.authorId]?.image,
          animate: _fresh.contains(m.id),
          onFailedTap: () => _onFailedTap(m),
        ),
      );
    }
    return out;
  }

  Future<void> _whatsapp(BuildContext context, StaffRef s) async {
    final digits = (s.phone ?? '').replaceAll(RegExp(r'[^0-9]'), '');
    final uri = Uri.parse('https://wa.me/$digits');
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) context.toast('No se pudo abrir WhatsApp.', error: true);
  }
}

String dayKeyOf(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

// ── Cabecera ─────────────────────────────────────────────────────────────

class _Header extends StatelessWidget {
  const _Header({required this.team, required this.reconnecting, required this.onWhatsapp, this.faces = const {}});
  final ClientTeam? team;

  /// Las caras que trae el hilo, por id (el equipo llega sin foto).
  final Map<String, Reader> faces;
  final bool reconnecting;
  final ValueChanged<StaffRef> onWhatsapp;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final people = [team?.trainer, team?.nutritionist].whereType<StaffRef>().toList();
    final phone = team?.withPhone.firstOrNull;
    final names = people.map((p) => p.name.split(' ').first).join(' y ');
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 10, 16, 8),
      child: Row(
        children: [
          if (people.isNotEmpty) ...[
            SizedBox(
              width: 44 + (people.length - 1) * 30,
              height: 44,
              child: Stack(
                children: [
                  for (var i = people.length - 1; i >= 0; i--)
                    Positioned(
                      left: i * 30.0,
                      child: PersonAvatar(name: people[i].name, image: faces[people[i].id]?.image, size: 44, ring: g.canvas),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 12),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Una palabra no se parte: con letra grande, se achica.
                const FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    'Mensajes',
                    maxLines: 1,
                    style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800, letterSpacing: -0.8, height: 1.1),
                  ),
                ),
                const SizedBox(height: 2),
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 250),
                  child: reconnecting
                      ? Row(
                          key: const ValueKey('re'),
                          children: [
                            PulseDots(color: g.mutedForeground, size: 5),
                            const SizedBox(width: 6),
                            Flexible(child: Muted('Reconectando…', size: 12.5, maxLines: 1)),
                          ],
                        )
                      : Muted(
                          people.isEmpty ? 'Con tu equipo' : 'Con $names',
                          key: const ValueKey('team'),
                          size: 13,
                          maxLines: 1,
                        ),
                ),
              ],
            ),
          ),
          if (phone != null)
            Semantics(
              button: true,
              label: 'Escribir a ${phone.name.split(' ').first} por WhatsApp',
              onTap: () => onWhatsapp(phone), // excludeSemantics se lleva el del Pressable
              excludeSemantics: true,
              child: Pressable(
                key: const Key('whatsapp'),
                onTap: () => onWhatsapp(phone),
                child: Container(
                  height: 42,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(21)),
                  child: Row(
                    children: [
                      Icon(Icons.call_rounded, size: 17, color: b.softForeground),
                      const SizedBox(width: 6),
                      Text(
                        'WhatsApp',
                        style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: b.softForeground),
                      ),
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

// ── Burbujas ─────────────────────────────────────────────────────────────

class _DayChip extends StatelessWidget {
  const _DayChip({super.key, required this.label});
  final String label;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
          decoration: BoxDecoration(color: g.card.withValues(alpha: 0.8), borderRadius: BorderRadius.circular(12)),
          child: Text(
            label,
            style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: g.mutedForeground),
          ),
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({
    super.key,
    required this.message,
    required this.mine,
    required this.first,
    required this.last,
    required this.seen,
    required this.showSeenLabel,
    required this.animate,
    required this.onFailedTap,
    this.seenBy = const [],
    this.face,
  });

  final Message message;

  /// La foto del autor (la del mensaje o, si llegó sin ella, la que conocemos del hilo).
  final String? face;
  final bool mine;
  final bool first;
  final bool last;
  final bool seen;
  final bool showSeenLabel;

  /// Con [showSeenLabel]: las caras de quienes lo vieron.
  final List<Reader> seenBy;
  final bool animate;
  final VoidCallback onFailedTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final m = message;
    const r = Radius.circular(20);
    const tail = Radius.circular(6);
    final radius = BorderRadius.only(
      topLeft: !mine && !first ? tail : r,
      bottomLeft: !mine && !last ? tail : (!mine ? tail : r),
      topRight: mine && !first ? tail : r,
      bottomRight: mine ? tail : r,
    );
    final maxW = MediaQuery.sizeOf(context).width * 0.74;
    final hasPhotos = m.photoUrls.isNotEmpty || m.localPhotos.isNotEmpty;
    final ink = mine ? b.fillForeground : g.foreground;
    final bubble = Container(
      constraints: BoxConstraints(maxWidth: maxW),
      padding: hasPhotos ? const EdgeInsets.all(4) : const EdgeInsets.fromLTRB(14, 10, 14, 10),
      decoration: BoxDecoration(
        gradient: mine ? b.heroGradient : null,
        color: mine ? null : g.card,
        borderRadius: radius,
        border: mine ? null : Border.all(color: g.border.withValues(alpha: 0.6)),
        boxShadow: mine ? b.lift : null,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (hasPhotos) _PhotoGrid(message: m, radius: 16, width: maxW - 8),
          if (m.body.isNotEmpty)
            Padding(
              padding: hasPhotos ? const EdgeInsets.fromLTRB(10, 8, 10, 6) : EdgeInsets.zero,
              child: Text(
                m.body,
                // Lo propio va sobre el color: en seminegrita, como toda letra sobre un relleno (3:1).
                style: TextStyle(color: ink, fontSize: 15.5, height: 1.35, fontWeight: mine ? FontWeight.w600 : FontWeight.w500),
              ),
            ),
        ],
      ),
    );
    Widget row = Row(
      mainAxisAlignment: mine ? MainAxisAlignment.end : MainAxisAlignment.start,
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        if (!mine) ...[SizedBox(width: 30, child: last ? PersonAvatar(name: m.authorName, image: face ?? m.authorImage, size: 30) : null), const SizedBox(width: 8)],
        Flexible(
          child: Opacity(
            opacity: m.pending ? 0.75 : 1,
            child: m.failed ? GestureDetector(onTap: onFailedTap, child: bubble) : bubble,
          ),
        ),
      ],
    );
    final column = Padding(
      padding: EdgeInsets.only(top: first ? 6 : 2),
      child: Column(
        crossAxisAlignment: mine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          if (!mine && first)
            Padding(
              padding: const EdgeInsets.only(left: 50, bottom: 4),
              child: Text(
                m.authorName,
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: g.mutedForeground),
              ),
            ),
          row,
          if (last || m.pending || m.failed)
            Padding(
              padding: EdgeInsets.only(top: 4, left: mine ? 0 : 50, right: 4, bottom: 4),
              child: _Meta(message: m, mine: mine, seen: seen, showSeenLabel: showSeenLabel, seenBy: seenBy),
            ),
        ],
      ),
    );
    final semantics = Semantics(
      label: [
        mine ? 'Tú' : m.authorName,
        if (m.body.isNotEmpty) m.body,
        if (hasPhotos) '${m.photoUrls.length + m.localPhotos.length} fotos',
        if (m.failed) 'No se envió. Toca para reintentar',
      ].join('. '),
      child: column,
    );
    if (!animate || Motion.reduced(context)) return semantics;
    // Lo nuevo entra desde su lado con resorte, desde la esquina de la colita.
    return semantics
        .animate()
        .fadeIn(duration: 160.ms)
        .scaleXY(
          begin: 0.6,
          end: 1,
          duration: 620.ms,
          curve: Motion.bouncyCurve,
          alignment: mine ? Alignment.bottomRight : Alignment.bottomLeft,
        )
        .moveY(begin: 18, end: 0, duration: 620.ms, curve: Motion.bouncyCurve);
  }
}

class _Meta extends StatelessWidget {
  const _Meta({required this.message, required this.mine, required this.seen, required this.showSeenLabel, this.seenBy = const []});
  final Message message;
  final bool mine;
  final bool seen;
  final bool showSeenLabel;
  final List<Reader> seenBy;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final m = message;
    final style = TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: g.mutedForeground);
    final danger = b.dark ? const Color(0xffff7a7a) : context.brand.danger;
    if (m.failed) {
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.error_rounded, size: 14, color: danger),
          const SizedBox(width: 4),
          Flexible(
            child: Text('No se envió · Toca para reintentar', style: style.copyWith(color: danger)),
          ),
        ],
      );
    }
    final at = m.at;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(m.pending ? 'Enviando…' : (at == null ? '' : timeOf(at)), style: style),
        if (mine && !m.pending) ...[
          const SizedBox(width: 4),
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 300),
            transitionBuilder: (c, a) => ScaleTransition(scale: a, child: c),
            child: Icon(
              seen ? Icons.done_all_rounded : Icons.done_rounded,
              key: ValueKey(seen),
              size: 15,
              color: seen ? b.fill : g.mutedForeground,
            ),
          ),
          if (showSeenLabel) ...[
            const SizedBox(width: 3),
            _SeenBy(readers: seenBy, style: style.copyWith(color: b.fill)).animate().fadeIn(duration: 300.ms),
          ],
        ],
      ],
    );
  }
}

/// "Visto" con las caras de quienes lo leyeron (hasta tres, encimadas). TalkBack dice sus nombres.
class _SeenBy extends StatelessWidget {
  const _SeenBy({required this.readers, required this.style});
  final List<Reader> readers;
  final TextStyle style;

  @override
  Widget build(BuildContext context) {
    final named = readers.where((r) => r.name.isNotEmpty).toList();
    final shown = named.take(3).toList();
    final first = named.map((r) => r.name.split(' ').first).toList();
    final who = switch (first.length) {
      0 => '',
      1 => first[0],
      _ => '${first.sublist(0, first.length - 1).join(', ')} y ${first.last}',
    };
    const size = 16.0;
    const step = 11.0;
    return Semantics(
      label: who.isEmpty ? 'Visto' : 'Visto por $who',
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('Visto', style: style),
          if (shown.isNotEmpty) ...[
            const SizedBox(width: 5),
            SizedBox(
              width: size + (shown.length - 1) * step,
              height: size,
              child: Stack(
                children: [
                  for (var i = shown.length - 1; i >= 0; i--)
                    Positioned(
                      left: i * step,
                      child: PersonAvatar(
                        key: ValueKey(shown[i].id),
                        name: shown[i].name,
                        image: shown[i].image,
                        size: size,
                        ring: context.grays.canvas,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _PhotoGrid extends StatelessWidget {
  const _PhotoGrid({required this.message, required this.radius, required this.width});
  final Message message;
  final double radius;
  final double width;

  @override
  Widget build(BuildContext context) {
    final m = message;
    final local = m.localPhotos.isNotEmpty;
    final n = local ? m.localPhotos.length : m.photoUrls.length;
    final date = m.createdAt.length >= 10 ? m.createdAt.substring(0, 10) : m.createdAt;
    final photos = [for (final u in m.photoUrls) ProgressPhoto(date: date, url: u, checkinId: m.id)];
    Widget tile(int i) {
      final img = local
          ? Image.memory(m.localPhotos[i].bytes, fit: BoxFit.cover)
          : Hero(tag: 'progress-photo-${m.photoUrls[i]}', child: ApiImage(m.photoUrls[i]));
      return GestureDetector(
        onTap: local
            ? null
            : () {
                // Sin esto, al cerrar el visor vuelve el foco al campo y se abre el teclado.
                FocusManager.instance.primaryFocus?.unfocus();
                openPhotoViewer(context, photos, i);
              },
        child: Stack(
          fit: StackFit.expand,
          children: [
            img,
            if (m.pending)
              ColoredBox(
                color: Colors.black.withValues(alpha: 0.25),
                child: const Center(
                  child: SizedBox(width: 26, height: 14, child: PulseDots(color: Colors.white)),
                ),
              ),
          ],
        ),
      );
    }

    final gap = 3.0;
    final w = width.clamp(120.0, 300.0);
    Widget grid;
    if (n == 1) {
      grid = SizedBox(width: w, height: w * 0.8, child: tile(0));
    } else if (n == 2) {
      grid = SizedBox(
        width: w,
        height: w / 2,
        child: Row(
          children: [
            Expanded(child: tile(0)),
            SizedBox(width: gap),
            Expanded(child: tile(1)),
          ],
        ),
      );
    } else {
      grid = SizedBox(
        width: w,
        height: w * 0.75,
        child: Row(
          children: [
            Expanded(flex: 2, child: tile(0)),
            SizedBox(width: gap),
            Expanded(
              child: Column(
                children: [
                  Expanded(child: tile(1)),
                  SizedBox(height: gap),
                  Expanded(child: tile(2)),
                ],
              ),
            ),
          ],
        ),
      );
    }
    return ClipRRect(borderRadius: BorderRadius.circular(radius), child: grid);
  }
}

/// El texto de la píldora aparece a la par que se estira (no después ni de golpe).
class _FadeInText extends StatelessWidget {
  const _FadeInText(this.text, {required this.style});
  final String text;
  final TextStyle style;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: 1),
    duration: const Duration(milliseconds: 260),
    curve: Curves.easeOut,
    builder: (_, t, child) => Opacity(opacity: t, child: child),
    child: Text(text, style: style, maxLines: 1, softWrap: false),
  );
}

class _JumpPill extends StatelessWidget {
  const _JumpPill({super.key, required this.unseen, required this.onTap});
  final int unseen;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final news = unseen > 0;
    const d = Duration(milliseconds: 380);
    final ink = news ? b.fillForeground : g.foreground;
    // Vidrio cuando es solo la flecha; degradado de la marca cuando trae nuevos. El mismo control
    // se estira con resorte y cambia de color: nunca hay dos a la vez.
    return Semantics(
      button: true,
      label: news ? '$unseen mensajes nuevos. Ir al final' : 'Ir al final',
      onTap: onTap, // excludeSemantics se lleva el del Pressable
      excludeSemantics: true,
      child: Pressable(
        onTap: onTap,
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(21),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: b.dark ? 0.4 : 0.12),
                blurRadius: 12,
                offset: const Offset(0, 2),
              ),
            ],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(21),
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
              child: AnimatedContainer(
                duration: d,
                curve: Curves.easeOutCubic,
                height: 42,
                padding: EdgeInsets.symmetric(horizontal: news ? 16 : 11),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(21),
                  gradient: news
                      ? b.heroGradient
                      : LinearGradient(colors: [g.card.withValues(alpha: 0.82), g.card.withValues(alpha: 0.82)]),
                  border: Border.all(color: (b.dark ? Colors.white : Colors.black).withValues(alpha: news ? 0 : 0.07)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AnimatedSize(
                      duration: d,
                      curve: Motion.bouncyCurve,
                      child: news
                          ? Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: _FadeInText(
                                unseen == 1 ? '1 nuevo' : '$unseen nuevos',
                                style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: ink),
                              ),
                            )
                          : const SizedBox.shrink(),
                    ),
                    AnimatedSwitcher(
                      duration: d,
                      child: Icon(Icons.arrow_downward_rounded, key: ValueKey(news), size: 19, color: ink),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ── Compositor ───────────────────────────────────────────────────────────

class _Composer extends StatelessWidget {
  const _Composer({
    required this.controller,
    required this.focus,
    required this.attachments,
    required this.enabled,
    required this.onAttach,
    required this.onRemove,
    required this.onSend,
  });

  final TextEditingController controller;
  final FocusNode focus;
  final List<UploadImage> attachments;
  final bool enabled;
  final VoidCallback onAttach;
  final ValueChanged<int> onRemove;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final canSend = enabled && (controller.text.trim().isNotEmpty || attachments.isNotEmpty);
    return ClipRect(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: Container(
          decoration: BoxDecoration(
            color: g.canvas.withValues(alpha: 0.72),
            border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.5))),
          ),
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              AnimatedSize(
                duration: const Duration(milliseconds: 260),
                curve: Curves.easeOutCubic,
                alignment: Alignment.bottomCenter,
                child: attachments.isEmpty
                    ? const SizedBox(width: double.infinity)
                    : Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: SizedBox(
                          height: 72,
                          child: Row(
                            children: [
                              for (var i = 0; i < attachments.length; i++)
                                Padding(
                                  padding: const EdgeInsets.only(right: 8),
                                  child: PopIn(
                                    key: ValueKey(attachments[i]),
                                    index: 0,
                                    child: _AttachmentThumb(image: attachments[i], onRemove: () => onRemove(i)),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ),
              ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  RoundIconButton(
                    key: const Key('message-attach'),
                    icon: Icons.add_photo_alternate_rounded,
                    tooltip: attachments.length >= 3 ? 'Máximo 3 fotos' : 'Adjuntar foto',
                    size: 46,
                    onTap: enabled && attachments.length < 3 ? onAttach : null,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      key: const Key('message-input'),
                      controller: controller,
                      focusNode: focus,
                      enabled: enabled,
                      minLines: 1,
                      maxLines: 5,
                      maxLength: 4000,
                      textCapitalization: TextCapitalization.sentences,
                      style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w500, height: 1.3),
                      decoration: InputDecoration(
                        hintText: 'Escribe un mensaje',
                        counterText: '',
                        filled: true,
                        fillColor: g.card,
                        isDense: true,
                        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(23), borderSide: BorderSide.none),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(23),
                          borderSide: BorderSide(color: g.border.withValues(alpha: 0.6)),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(23),
                          borderSide: BorderSide(color: b.fill, width: 1.5),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  _SendButton(enabled: canSend, onTap: onSend),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SendButton extends StatelessWidget {
  const _SendButton({required this.enabled, required this.onTap});
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Semantics(
      button: true,
      enabled: enabled,
      label: 'Enviar',
      onTap: enabled ? onTap : null, // excludeSemantics se lleva el del Pressable
      excludeSemantics: true,
      child: Pressable(
        key: const Key('message-send'),
        onTap: enabled ? onTap : null,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOutCubic,
          width: 46,
          height: 46,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: enabled ? b.heroGradient : null,
            color: enabled ? null : g.secondary,
            boxShadow: enabled ? b.lift : null,
          ),
          child: AnimatedRotation(
            duration: const Duration(milliseconds: 420),
            curve: Motion.bouncyCurve,
            turns: enabled ? 0 : -0.08,
            child: Icon(Icons.send_rounded, size: 20, color: enabled ? b.fillForeground : g.mutedForeground),
          ),
        ),
      ),
    );
  }
}

class _AttachmentThumb extends StatelessWidget {
  const _AttachmentThumb({required this.image, required this.onRemove});
  final UploadImage image;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 72,
    height: 72,
    child: Stack(
      fit: StackFit.expand,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: Image.memory(image.bytes, fit: BoxFit.cover),
        ),
        Positioned(
          right: -6,
          top: -6,
          child: Semantics(
            button: true,
            label: 'Quitar foto',
            excludeSemantics: true,
            child: GestureDetector(
              onTap: onRemove,
              behavior: HitTestBehavior.opaque,
              child: SizedBox(
                width: 36,
                height: 36,
                child: Center(
                  child: Container(
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.6), shape: BoxShape.circle),
                    child: const Icon(Icons.close_rounded, size: 14, color: Colors.white),
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

// ── Vacío y carga ────────────────────────────────────────────────────────

class _EmptyThread extends StatelessWidget {
  const _EmptyThread({required this.onSuggestion});
  final ValueChanged<String> onSuggestion;

  static const suggestions = ['¿Puedo cambiar un ejercicio?', 'Tengo una duda con mi dieta', 'Hoy no pude entrenar'];

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return ListView(
      padding: const EdgeInsets.fromLTRB(28, 30, 28, 20),
      children: [
        Center(
          child: EmptyPlate(color: b.fill, track: b.grays.track, icon: Icons.forum_rounded),
        ),
        const SizedBox(height: 18),
        const Text(
          'Escríbele a tu equipo',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: -0.4),
        ),
        const SizedBox(height: 6),
        const Muted(
          'Tu entrenador o nutricionista te responde aquí. También puedes mandarles fotos.',
          align: TextAlign.center,
          size: 14,
        ),
        const SizedBox(height: 18),
        Wrap(
          alignment: WrapAlignment.center,
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (i, s) in suggestions.indexed)
              PopIn(
                index: i,
                child: Pill(label: s, selected: false, onTap: () => onSuggestion(s)),
              ),
          ],
        ),
      ],
    );
  }
}

class _ThreadSkeleton extends StatelessWidget {
  const _ThreadSkeleton();

  @override
  Widget build(BuildContext context) => Shimmer(
    child: ListView(
      physics: const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(14, 20, 14, 12),
      children: [
        for (final (i, w) in [0.62, 0.45, 0.7, 0.38, 0.55].indexed)
          Align(
            alignment: i.isOdd ? Alignment.centerRight : Alignment.centerLeft,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: FractionallySizedBox(widthFactor: w, child: const Bone(height: 48, radius: 20)),
            ),
          ),
      ],
    ),
  );
}
