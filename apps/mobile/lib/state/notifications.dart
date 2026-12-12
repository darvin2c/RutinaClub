import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart' show CancelToken;
import 'package:flutter/widgets.dart' show AppLifecycleListener;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api/api_client.dart';
import '../core/push.dart';
import '../data/repositories.dart';
import '../models/json.dart';
import '../models/notification.dart';
import 'services.dart';
import 'session.dart';

/// Los avisos nuevos en vivo (`/api/notifications/stream`) mientras hay sesión. Reconecta solo
/// (1 s, 2 s, 4 s… hasta 15 s) y se detiene si el servidor manda `closed`.
class NotificationsLive {
  NotificationsLive(this._open, {this.maxBackoff = const Duration(seconds: 15)});

  final Future<Stream<SseEvent>> Function(CancelToken cancel) _open;
  final Duration maxBackoff;

  final _events = StreamController<AppNotification>.broadcast();
  Stream<AppNotification> get events => _events.stream;

  /// El Inicio del equipo cambió (`inbox`: propuestas, atención, el día): se vuelve a pedir.
  final _inbox = StreamController<List<String>>.broadcast();
  Stream<List<String>> get inbox => _inbox.stream;

  /// Se emite al reconectar: lo que llegó mientras no había conexión se pide aparte.
  final _reconnected = StreamController<void>.broadcast();
  Stream<void> get reconnected => _reconnected.stream;

  bool _stopped = true;
  bool _wasConnected = false;
  int _failures = 0;
  Duration? _serverRetry;
  CancelToken? _cancel;
  StreamSubscription<SseEvent>? _sub;
  Timer? _retry;

  void start() {
    if (!_stopped) return;
    _stopped = false;
    _connect();
  }

  void stop() {
    _stopped = true;
    _retry?.cancel();
    // Se cancela el pedido con la suscripción todavía escuchando, ya sin efectos: Dio cierra el
    // flujo con el error de la cancelación, la suscripción lo recibe y se cierra sola
    // (cancelOnError). Soltarla antes dejaba ese error suelto.
    final cancel = _cancel, sub = _sub;
    _sub = null;
    if (cancel != null && !cancel.isCancelled && sub != null) {
      sub
        ..onData((_) {})
        ..onError((_) {})
        ..onDone(() {});
      cancel.cancel();
    } else {
      sub?.cancel();
      cancel?.cancel();
    }
  }

  void dispose() {
    stop();
    _events.close();
    _inbox.close();
    _reconnected.close();
  }

  Future<void> _connect() async {
    if (_stopped) return;
    _cancel = CancelToken();
    try {
      final stream = await _open(_cancel!);
      if (_stopped) return;
      _sub = stream.listen(_onEvent, onError: (_) => _scheduleRetry(), onDone: _scheduleRetry, cancelOnError: true);
    } on ApiException catch (e) {
      // Sin sesión o sin acceso no tiene sentido insistir; sin red o con el servidor caído, sí.
      if (e.status != null && e.status! >= 400 && e.status! < 500 && e.status != 408 && e.status != 429) {
        stop();
      } else {
        _scheduleRetry();
      }
    } catch (_) {
      _scheduleRetry();
    }
  }

  void _onEvent(SseEvent e) {
    if (_stopped) return; // llegó tras cerrar: ya no hay a quién avisar
    if (e.retry != null) _serverRetry = e.retry;
    switch (e.event) {
      case 'ready':
        _failures = 0;
        if (_wasConnected && !_reconnected.isClosed) _reconnected.add(null);
        _wasConnected = true;
      case 'notification':
        try {
          final j = jsonDecode(e.data);
          if (j is Map && !_events.isClosed) _events.add(AppNotification.fromJson(asJson(j)));
        } catch (_) {}
      case 'inbox':
        try {
          final j = jsonDecode(e.data);
          final changed = j is Map && j['changed'] is List ? [for (final c in j['changed'] as List) '$c'] : <String>[];
          if (!_inbox.isClosed) _inbox.add(changed);
        } catch (_) {}
      case 'closed':
        stop();
    }
  }

  void _scheduleRetry() {
    if (_stopped) return;
    _failures++;
    final backoff = Duration(seconds: 1 << (_failures - 1).clamp(0, 4));
    var wait = _serverRetry != null && _serverRetry! > backoff ? _serverRetry! : backoff;
    if (wait > maxBackoff) wait = maxBackoff;
    _retry?.cancel();
    _retry = Timer(wait, _connect);
  }
}

/// La conexión en vivo: existe mientras hay sesión.
final notificationsLiveProvider = Provider<NotificationsLive?>((ref) {
  final ready = ref.watch(sessionProvider.select((s) => s.status == SessionStatus.ready && s.me != null));
  if (!ready) return null;
  final repo = ref.read(servicesProvider).notifications;
  final live = NotificationsLive((cancel) => repo.stream(cancel: cancel))..start();
  ref.onDispose(live.dispose);
  return live;
});

/// Los avisos nuevos (para el aviso dentro de la app).
final liveNotificationsProvider = StreamProvider<AppNotification>((ref) {
  final live = ref.watch(notificationsLiveProvider);
  return live?.events ?? const Stream.empty();
});

/// Sin leer: el total (la campana) y por organización (el selector).
class Unread {
  const Unread({this.total = 0, this.byOrg = const {}, this.items = const []});
  final int total;
  final Map<String, int> byOrg;

  /// Los sin leer conocidos (hasta 100): para marcar los de un hilo al abrirlo.
  final List<AppNotification> items;

  int of(String orgId) => byOrg[orgId] ?? 0;
}

class UnreadNotifier extends Notifier<Unread> {
  @override
  Unread build() {
    final live = ref.watch(notificationsLiveProvider);
    if (live == null) return const Unread();
    final subs = [
      live.events.listen((n) {
        if (!n.unread) return;
        _add(n.orgId, 1);
        state = Unread(total: state.total, byOrg: state.byOrg, items: [n, ...state.items]);
      }),
      live.reconnected.listen((_) => refresh()),
    ];
    // Al volver a la app (los push pudieron llegar con la conexión cerrada).
    final lifecycle = AppLifecycleListener(onResume: refresh);
    ref.onDispose(() {
      for (final s in subs) {
        s.cancel();
      }
      lifecycle.dispose();
    });
    Future.microtask(refresh);
    return const Unread();
  }

  Future<void> refresh() async {
    try {
      final page = await ref.read(servicesProvider).notifications.page(unread: true, limit: 100);
      if (!ref.mounted) return;
      final byOrg = <String, int>{};
      for (final n in page.items) {
        if (n.orgId != null) byOrg[n.orgId!] = (byOrg[n.orgId!] ?? 0) + 1;
      }
      state = Unread(total: page.unreadCount, byOrg: byOrg, items: page.items);
    } on ApiException {
      // Sin red: queda lo que había.
    }
  }

  void _add(String? orgId, int n) {
    final byOrg = {...state.byOrg};
    if (orgId != null) byOrg[orgId] = ((byOrg[orgId] ?? 0) + n).clamp(0, 1 << 30);
    state = Unread(total: (state.total + n).clamp(0, 1 << 30), byOrg: byOrg, items: state.items);
  }

  /// Con el hilo abierto, sus avisos de mensaje ya están vistos.
  Future<void> readKind(String kind, String? orgId) async {
    final ids = [for (final n in state.items) if (n.kind == kind && n.orgId == orgId) n.id];
    if (ids.isEmpty) return;
    try {
      await ref.read(servicesProvider).notifications.markRead(ids);
      await refresh();
    } on ApiException {
      // Quedan sin leer; se marcan la próxima vez.
    }
  }

  /// Lo que la bandeja acaba de marcar como leído.
  void read(Iterable<AppNotification> items) {
    for (final n in items) {
      _add(n.orgId, -1);
    }
  }

  void clear() => state = const Unread();
}

final unreadProvider = NotifierProvider<UnreadNotifier, Unread>(UnreadNotifier.new);

/// La bandeja: los avisos de todas las organizaciones, del más nuevo al más antiguo.
class Inbox {
  const Inbox({this.items = const [], this.nextCursor, this.loadingMore = false});
  final List<AppNotification> items;
  final String? nextCursor;
  final bool loadingMore;

  Inbox copyWith({List<AppNotification>? items, String? Function()? nextCursor, bool? loadingMore}) => Inbox(
        items: items ?? this.items,
        nextCursor: nextCursor != null ? nextCursor() : this.nextCursor,
        loadingMore: loadingMore ?? this.loadingMore,
      );
}

class InboxNotifier extends AsyncNotifier<Inbox> {
  NotificationsRepository get _repo => ref.read(servicesProvider).notifications;

  @override
  Future<Inbox> build() async {
    final live = ref.watch(notificationsLiveProvider);
    if (live != null) {
      final sub = live.events.listen((n) {
        final now = state.value;
        if (now == null || now.items.any((e) => e.id == n.id)) return;
        state = AsyncData(now.copyWith(items: [n, ...now.items]));
      });
      final again = live.reconnected.listen((_) => reload());
      ref.onDispose(() {
        sub.cancel();
        again.cancel();
      });
    }
    final page = await _repo.page();
    return Inbox(items: page.items, nextCursor: page.nextCursor);
  }

  Future<void> reload() async {
    try {
      final page = await _repo.page();
      if (ref.mounted) state = AsyncData(Inbox(items: page.items, nextCursor: page.nextCursor));
    } on ApiException {
      // Se queda con lo que había.
    }
  }

  Future<void> loadMore() async {
    final now = state.value;
    if (now == null || now.nextCursor == null || now.loadingMore) return;
    state = AsyncData(now.copyWith(loadingMore: true));
    try {
      final page = await _repo.page(cursor: now.nextCursor);
      if (!ref.mounted) return;
      final seen = {for (final n in now.items) n.id};
      state = AsyncData(Inbox(items: [...now.items, ...page.items.where((n) => !seen.contains(n.id))], nextCursor: page.nextCursor));
    } on ApiException {
      if (ref.mounted) state = AsyncData(now.copyWith(loadingMore: false));
    }
  }

  /// Marca leídos (al tocar uno, o todos). Se ve al instante; si falla, vuelve como estaba.
  Future<void> markRead([List<String>? ids]) async {
    final now = state.value;
    final targets = now?.items.where((n) => n.unread && (ids == null || ids.contains(n.id))).toList() ?? const [];
    if (now != null && targets.isNotEmpty) {
      final at = DateTime.now();
      final changed = {for (final n in targets) n.id};
      state = AsyncData(now.copyWith(items: [for (final n in now.items) changed.contains(n.id) ? n.read(at) : n]));
    }
    final unread = ref.read(unreadProvider.notifier);
    try {
      await _repo.markRead(ids);
      if (ids == null) {
        unread.clear();
      } else {
        unread.read(targets);
      }
    } on ApiException {
      if (now != null && ref.mounted) state = AsyncData(now);
      rethrow;
    }
  }
}

final inboxProvider = AsyncNotifierProvider.autoDispose<InboxNotifier, Inbox>(InboxNotifier.new);

/// Preferencias de avisos. Cada cambio se guarda al momento (y se deshace si falla).
class PrefsNotifier extends AsyncNotifier<NotificationPrefs> {
  @override
  Future<NotificationPrefs> build() => ref.read(servicesProvider).notifications.prefs();

  Future<void> save(NotificationPrefs next) async {
    final before = state.value;
    state = AsyncData(next);
    try {
      final saved = await ref.read(servicesProvider).notifications.savePrefs(next);
      if (ref.mounted && identical(state.value, next)) state = AsyncData(saved);
    } on ApiException {
      if (before != null && ref.mounted) state = AsyncData(before);
      rethrow;
    }
  }
}

final notificationPrefsProvider = AsyncNotifierProvider.autoDispose<PrefsNotifier, NotificationPrefs>(PrefsNotifier.new);

// ── Push del sistema ────────────────────────────────────────────────────────

/// Lo que dejó el teléfono: si ya se puede avisar, y registra el token en la API.
class PushNotifier extends Notifier<PushPermission?> {
  PushService get _push => ref.read(servicesProvider).push;

  @override
  PushPermission? build() {
    final ready = ref.watch(sessionProvider.select((s) => s.status == SessionStatus.ready && s.me != null));
    if (!ready || !_push.available) return null;
    final sub = _push.tokenRefresh.listen(_register);
    final lifecycle = AppLifecycleListener(onResume: check); // pudo cambiarlo en los ajustes
    ref.onDispose(() {
      sub.cancel();
      lifecycle.dispose();
    });
    Future.microtask(check);
    return null;
  }

  /// Lee el permiso; si está dado, registra (o renueva) el token.
  Future<void> check() async {
    final p = await _push.permission();
    if (!ref.mounted) return;
    state = p;
    if (p == PushPermission.granted) await _register(await _push.token());
  }

  /// Pide el permiso con el diálogo del sistema; si Android ya no lo deja, abre sus ajustes (al
  /// volver a la app se lee de nuevo).
  Future<PushPermission> enable() async {
    if (state == PushPermission.blocked) {
      await _push.openSettings();
      return PushPermission.blocked;
    }
    final p = await _push.request();
    if (!ref.mounted) return p;
    state = p;
    if (p == PushPermission.granted) await _register(await _push.token());
    return p;
  }

  Future<void> _register(String? token) async {
    if (token == null) return;
    final s = ref.read(servicesProvider);
    try {
      await s.notifications.registerDevice(token);
      await s.local.write(pushTokenKey, token);
    } on ApiException {
      // Sin red: se reintenta al volver a la app.
    }
  }
}

final pushProvider = NotifierProvider<PushNotifier, PushPermission?>(PushNotifier.new);

/// Un aviso para abrir (tocado en el sistema o en la app). Queda guardado hasta que la app está
/// lista para mostrarlo (p. ej. si el toque abrió la app desde cero).
class OpenRequest {
  const OpenRequest({required this.kind, this.orgId, this.notificationId, this.data = const {}});

  /// El push trae los datos del aviso aplanados (`hireRequestId`…) junto a `kind`.
  factory OpenRequest.fromData(Map<String, String> d) =>
      OpenRequest(kind: d['kind'] ?? '', orgId: d['orgId'], notificationId: d['notificationId'], data: d);

  final String kind;
  final String? orgId;
  final String? notificationId;
  final Map<String, String> data;
}

class PendingOpen extends Notifier<OpenRequest?> {
  @override
  OpenRequest? build() {
    final push = ref.read(servicesProvider).push;
    final sub = push.opened.listen((d) => state = OpenRequest.fromData(d));
    ref.onDispose(sub.cancel);
    push.initialOpened().then((d) {
      if (d != null && ref.mounted) state = OpenRequest.fromData(d);
    });
    return null;
  }

  void open(OpenRequest r) => state = r;

  OpenRequest? take() {
    final r = state;
    state = null;
    return r;
  }
}

final pendingOpenProvider = NotifierProvider<PendingOpen, OpenRequest?>(PendingOpen.new);

