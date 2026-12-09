import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/core/storage/stores.dart';
import 'package:easygym/state/services.dart';

/// Lee una respuesta real de la API guardada en `test/fixtures/api/`.
dynamic fixture(String name) => jsonDecode(File('test/fixtures/api/$name.json').readAsStringSync());

class FakeRequest {
  FakeRequest(this.method, this.path, this.query, this.headers, this.body);
  final String method;
  final String path;
  final Map<String, dynamic> query;
  final Map<String, dynamic> headers;
  final Object? body;

  Map<String, dynamic> get json => body is Map ? (body as Map).cast<String, dynamic>() : {};
}

class FakeResponse {
  const FakeResponse(this.status, [this.body, this.headers = const {}]);
  final int status;
  final Object? body;
  final Map<String, String> headers;
}

/// Respuesta de texto tal cual (p. ej. `text/event-stream`).
class FakeRaw {
  const FakeRaw(this.text, {this.contentType = 'text/event-stream', this.status = 200});
  final String text;
  final String contentType;
  final int status;
}

typedef Handler = FutureOr<Object?> Function(FakeRequest req);

/// API simulada a nivel HTTP (adaptador de dio): rutas `MÉTODO /ruta` → respuesta.
class FakeApi implements HttpClientAdapter {
  final Map<String, Handler> routes = {};
  final List<FakeRequest> requests = [];

  /// Sin red: todo pedido falla como si no hubiera conexión.
  bool offline = false;

  void on(String method, String path, Handler h) => routes['$method $path'] = h;

  Iterable<FakeRequest> calls(String method, String path) =>
      requests.where((r) => r.method == method && r.path == path);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    if (offline) {
      throw DioException.connectionError(requestOptions: options, reason: 'sin red (prueba)');
    }
    Object? body = options.data;
    if (body is String) body = jsonDecode(body);
    final req = FakeRequest(options.method, options.uri.path, options.uri.queryParameters, options.headers, body);
    requests.add(req);
    final h = routes['${options.method} ${options.uri.path}'];
    Object? result;
    if (h == null) {
      result = FakeResponse(404, {
        'error': {'code': 'not_found', 'message': 'No existe ${options.method} ${options.uri.path} en la prueba'},
      });
    } else {
      result = await h(req);
    }
    if (result is FakeRaw) {
      return ResponseBody.fromBytes(
        utf8.encode(result.text),
        result.status,
        headers: {
          Headers.contentTypeHeader: [result.contentType],
        },
      );
    }
    final res = result is FakeResponse ? result : FakeResponse(200, result);
    final bytes = res.body == null ? <int>[] : utf8.encode(jsonEncode(res.body));
    return ResponseBody.fromBytes(
      bytes,
      res.status,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
        for (final e in res.headers.entries) e.key: [e.value],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

Services fakeServices(FakeApi api, {KeyValueStore? local, KeyValueStore? secure}) => Services(
      api: ApiClient(baseUrl: 'http://api.test', adapter: api),
      secure: secure ?? MemoryStore(),
      local: local ?? MemoryStore(),
    );

/// La API de la demo: Lucía, con las respuestas reales guardadas.
FakeApi demoApi() {
  final api = FakeApi();
  final me = fixture('me') as Map<String, dynamic>;
  final userId = (me['user'] as Map)['id'];
  api
    ..on('POST', '/api/auth/sign-in/email', (r) {
      if (r.json['password'] != 'demo1234') {
        return const FakeResponse(401, {'message': 'Invalid email or password', 'code': 'INVALID_EMAIL_OR_PASSWORD'});
      }
      return const FakeResponse(200, {'token': 'tok-123', 'redirect': false}, {'set-auth-token': 'tok-123'});
    })
    ..on('POST', '/api/auth/sign-out', (_) => {'success': true})
    ..on('GET', '/api/me', (_) => me)
    ..on('GET', '/api/me/plan', (_) => fixture('plan'))
    ..on('GET', '/api/food-logs', (_) => fixture('food_day'))
    ..on('GET', '/api/progress', (_) => fixture('progress'))
    ..on('GET', '/api/checkins', (_) => fixture('checkins'))
    ..on('GET', '/api/clients/$userId', (_) => fixture('client'))
    ..on('GET', '/api/exchange-groups', (_) => fixture('exchange_groups'))
    ..on('GET', '/api/foods', (_) => fixture('foods'))
    ..on('GET', '/api/threads/$userId/messages', (_) => fixture('messages'))
    ..on('POST', '/api/threads/$userId/read', (_) => const FakeResponse(204));
  return api;
}
