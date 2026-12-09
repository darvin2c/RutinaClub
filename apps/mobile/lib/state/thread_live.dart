import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart' show CancelToken;

import '../core/api/api_client.dart';
import '../data/repositories.dart';
import '../models/json.dart';
import '../models/tracking.dart';

sealed class ThreadEvent {}

class ThreadMessage extends ThreadEvent {
  ThreadMessage(this.message);
  final Message message;
}

class ThreadReadEvent extends ThreadEvent {
  ThreadReadEvent(this.read);
  final ThreadRead read;
}

/// Mantiene abierto el flujo SSE de un hilo: reconecta solo (1 s, 2 s, 4 s… hasta 15 s, o lo que
/// pida el servidor con `retry:`) y al volver pide lo perdido con `Last-Event-ID`. Si el servidor
/// manda `closed` (sesión terminada o sin acceso) no insiste.
class ThreadLive {
  ThreadLive({required this.repo, required this.clientId, this.maxBackoff = const Duration(seconds: 15)});

  final TrackingRepository repo;
  final String clientId;
  final Duration maxBackoff;

  final _events = StreamController<ThreadEvent>.broadcast();
  final _connected = StreamController<bool>.broadcast();
  Stream<ThreadEvent> get events => _events.stream;

  /// true al recibir `ready`; false al caerse.
  Stream<bool> get connection => _connected.stream;
  bool get isConnected => _isConnected;

  bool _isConnected = false;
  bool _stopped = false;
  String? _lastEventId;
  Duration? _serverRetry;
  int _failures = 0;
  CancelToken? _cancel;
  StreamSubscription<SseEvent>? _sub;
  Timer? _retry;

  void start() {
    _stopped = false;
    _connect();
  }

  void stop() {
    _stopped = true;
    _retry?.cancel();
    // Se cancela el pedido y la suscripción sigue escuchando: el error de la cancelación llega a
    // su onError (que ya no reintenta). Cortar primero la suscripción dejaba ese error suelto.
    // Si el flujo no reacciona a la cancelación, la suscripción se cierra igual un momento después.
    final cancel = _cancel, sub = _sub;
    _sub = null;
    if (cancel != null && !cancel.isCancelled) {
      cancel.cancel();
      if (sub != null) Timer(const Duration(seconds: 1), sub.cancel);
    } else {
      sub?.cancel();
    }
    _setConnected(false);
  }

  void dispose() {
    stop();
    _events.close();
    _connected.close();
  }

  void _setConnected(bool v) {
    if (_isConnected == v) return;
    _isConnected = v;
    if (!_connected.isClosed) _connected.add(v);
  }

  Future<void> _connect() async {
    if (_stopped) return;
    _cancel = CancelToken();
    try {
      final stream = await repo.threadStream(clientId, lastEventId: _lastEventId, cancel: _cancel);
      if (_stopped) return;
      _sub = stream.listen(_onEvent, onError: (_) => _scheduleRetry(), onDone: _scheduleRetry, cancelOnError: true);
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
        _setConnected(true);
      case 'message':
        if (e.id != null) _lastEventId = e.id;
        final j = _json(e.data);
        if (j != null) _events.add(ThreadMessage(Message.fromJson(j)));
      case 'read':
        final j = _json(e.data);
        if (j != null) _events.add(ThreadReadEvent(ThreadRead.fromJson(j)));
      case 'closed':
        stop();
    }
  }

  void _scheduleRetry() {
    _setConnected(false);
    if (_stopped) return;
    _failures++;
    final backoff = Duration(seconds: 1 << (_failures - 1).clamp(0, 4));
    var wait = _serverRetry != null && _serverRetry! > backoff ? _serverRetry! : backoff;
    if (wait > maxBackoff) wait = maxBackoff;
    _retry?.cancel();
    _retry = Timer(wait, _connect);
  }

  static Json? _json(String data) {
    try {
      final v = jsonDecode(data);
      return v is Map ? asJson(v) : null;
    } catch (_) {
      return null;
    }
  }
}
