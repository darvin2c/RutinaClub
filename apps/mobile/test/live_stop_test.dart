import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/core/api/sse.dart';
import 'package:easygym/data/repositories.dart';
import 'package:easygym/state/notifications.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  // Al salir de una pantalla con flujo en vivo, la cancelación del pedido no debe quedar como
  // error suelto (lo detectó integration_test/perf_test.dart al dejar Mensajes). Se prueba con Dio
  // de verdad contra un servidor SSE local: es Dio quien emite ese error.
  test('cerrar un flujo en vivo: el error de la cancelación no queda suelto', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final opened = Completer<void>();
    server.listen((req) async {
      req.response.headers.contentType = ContentType('text', 'event-stream');
      req.response.bufferOutput = false;
      req.response.write('event: ready\ndata: {}\n\n');
      await req.response.flush();
      if (!opened.isCompleted) opened.complete();
      // Se queda abierto como el servidor real.
    });
    final errors = <Object>[];
    await runZonedGuarded(() async {
      final repo = NotificationsRepository(ApiClient(baseUrl: 'http://127.0.0.1:${server.port}'));
      final live = NotificationsLive((cancel) => repo.stream(cancel: cancel));
      live.start();
      await opened.future;
      await Future<void>.delayed(const Duration(milliseconds: 100));
      live.dispose();
      await Future<void>.delayed(const Duration(milliseconds: 300));
    }, (e, _) => errors.add(e));
    await server.close(force: true);
    expect(errors, isEmpty);
  });

  test('cerrar un flujo que no reacciona a la cancelación: se suelta igual', () async {
    var cancelled = false;
    final source = StreamController<SseEvent>(onCancel: () => cancelled = true);
    final live = NotificationsLive((_) async => source.stream);
    live.start();
    await Future<void>.delayed(Duration.zero);
    live.stop();
    expect(cancelled, isFalse);
    await Future<void>.delayed(const Duration(milliseconds: 1100));
    expect(cancelled, isTrue);
  });

  test('la cancelación que llega antes de conectar no reintenta', () async {
    var opens = 0;
    final live = NotificationsLive((cancel) async {
      opens++;
      await cancel.whenCancel;
      throw DioException.requestCancelled(requestOptions: RequestOptions(), reason: 'cerrado');
    }, maxBackoff: const Duration(milliseconds: 10));
    live.start();
    await Future<void>.delayed(Duration.zero);
    live.stop();
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(opens, 1);
  });
}
