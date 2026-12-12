import 'dart:typed_data';

import 'package:dio/dio.dart';

import 'sse.dart';
export 'sse.dart';

/// La URL de la API: `--dart-define=API_URL=...`; en el emulador de Android, la máquina es 10.0.2.2.
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:8787');

/// Un error de la API, con el mensaje para la persona (`{"error": {"code", "message"}}`).
class ApiException implements Exception {
  const ApiException(this.code, this.message, {this.status, this.reason, this.details});

  final String code;
  final String message;
  final int? status;

  /// El código original del servicio de cuentas (`USER_ALREADY_EXISTS`…), si lo hay.
  final String? reason;

  /// Datos extra del error (p. ej. las organizaciones que impiden eliminar la cuenta).
  final Map<String, dynamic>? details;

  /// Sin conexión o la API no responde: el pedido se puede reintentar.
  bool get offline => code == 'offline';

  @override
  String toString() => message;

  static ApiException from(Object e) {
    if (e is ApiException) return e;
    if (e is DioException) {
      final data = e.response?.data;
      if (data is Map && data['error'] is Map) {
        final err = data['error'] as Map;
        final details = err['details'] is Map ? Map<String, dynamic>.from(err['details'] as Map) : null;
        return ApiException(
          '${err['code'] ?? 'error'}',
          '${err['message'] ?? 'Algo salió mal. Intenta de nuevo.'}',
          status: e.response?.statusCode,
          // Los 409 de la IA traen el motivo en `details.reason` (VERSION_CHANGED, SUPERSEDED…).
          reason: err['reason'] as String? ?? (details?['reason'] is String ? details!['reason'] as String : null),
          details: details,
        );
      }
      if (data is Map && data['message'] is String) {
        // Better Auth responde {message, code}.
        return ApiException(
          '${data['code'] ?? 'error'}',
          data['message'] as String,
          status: e.response?.statusCode,
          reason: data['code'] as String?,
        );
      }
      if (e.response == null) {
        return const ApiException('offline', 'Sin conexión. Revisa tu internet e intenta de nuevo.');
      }
      final status = e.response?.statusCode;
      if (status == 401) return ApiException('unauthenticated', 'Tu sesión terminó. Vuelve a entrar.', status: status);
      return ApiException('error', 'Algo salió mal ($status). Intenta de nuevo.', status: status);
    }
    return ApiException('error', 'Algo salió mal. Intenta de nuevo.');
  }
}

/// Cliente HTTP: pone el token (`Authorization: Bearer`) y la organización activa (`X-Org-Id`).
class ApiClient {
  ApiClient({required this.baseUrl, Dio? dio, HttpClientAdapter? adapter})
      : dio = dio ??
            Dio(
              BaseOptions(
                baseUrl: baseUrl,
                connectTimeout: const Duration(seconds: 10),
                receiveTimeout: const Duration(seconds: 60),
                sendTimeout: const Duration(seconds: 60),
              ),
            ) {
    if (adapter != null) this.dio.httpClientAdapter = adapter;
    this.dio.interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) {
              final t = token;
              if (t != null && t.isNotEmpty) options.headers['Authorization'] = 'Bearer $t';
              final org = orgId;
              if (org != null && org.isNotEmpty) options.headers['X-Org-Id'] = org;
              handler.next(options);
            },
            onError: (e, handler) {
              if (e.response?.statusCode == 401) onUnauthorized?.call();
              handler.next(e);
            },
          ),
        );
  }

  final String baseUrl;
  final Dio dio;
  String? token;
  String? orgId;
  void Function()? onUnauthorized;

  /// Cabeceras para pedir archivos privados (`/api/files/:key`).
  Map<String, String> get authHeaders => {
        if (token != null) 'Authorization': 'Bearer $token',
        'X-Org-Id': ?orgId,
      };

  /// Una URL de la API completa (los archivos vienen como ruta relativa).
  /// Los archivos los sirve la misma API: se piden siempre a [baseUrl], aunque vengan con otro host
  /// (en el emulador, `localhost` de la API es `10.0.2.2`).
  String resolve(String url) {
    final uri = Uri.tryParse(url);
    if (uri != null && uri.hasScheme) {
      if (uri.path.startsWith('/api/files/') ||
          uri.path.startsWith('/api/public/') ||
          uri.path.startsWith('/api/avatars/')) {
        return '$baseUrl${uri.path}${uri.hasQuery ? '?${uri.query}' : ''}';
      }
      return url;
    }
    return '$baseUrl${url.startsWith('/') ? '' : '/'}$url';
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) =>
      _run(() => dio.get<dynamic>(path, queryParameters: _clean(query)));

  Future<dynamic> post(String path, {Object? body}) => _run(() => dio.post<dynamic>(path, data: body ?? {}));

  Future<dynamic> put(String path, {Object? body}) => _run(() => dio.put<dynamic>(path, data: body ?? {}));

  Future<dynamic> patch(String path, {Object? body}) => _run(() => dio.patch<dynamic>(path, data: body ?? {}));

  Future<dynamic> delete(String path) => _run(() => dio.delete<dynamic>(path));

  /// Pedido completo, para leer cabeceras (el token de Better Auth llega en `set-auth-token`).
  Future<Response<dynamic>> postRaw(String path, {Object? body}) async {
    try {
      return await dio.post<dynamic>(path, data: body ?? {});
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  /// GET completo, para leer cabeceras (`X-Next-Cursor` de las páginas de mensajes).
  Future<Response<dynamic>> getRaw(String path, {Map<String, dynamic>? query}) async {
    try {
      return await dio.get<dynamic>(path, queryParameters: _clean(query));
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  /// Abre un flujo SSE. Sin tope de espera total: el servidor manda un latido cada 25 s, así que
  /// 70 s sin nada es una conexión muerta.
  Future<Stream<SseEvent>> openSse(String path, {String? lastEventId, CancelToken? cancel}) async {
    try {
      final res = await dio.get<ResponseBody>(
        path,
        cancelToken: cancel,
        options: Options(
          responseType: ResponseType.stream,
          receiveTimeout: const Duration(seconds: 70),
          headers: {'Accept': 'text/event-stream', 'Last-Event-ID': ?lastEventId},
        ),
      );
      return parseSse(res.data!.stream);
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  Future<dynamic> postMultipart(String path, FormData form) => _run(() => dio.post<dynamic>(path, data: form));

  Future<dynamic> patchMultipart(String path, FormData form) => _run(() => dio.patch<dynamic>(path, data: form));

  Future<dynamic> _run(Future<Response<dynamic>> Function() call) async {
    try {
      final res = await call();
      return res.data;
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  static Map<String, dynamic>? _clean(Map<String, dynamic>? q) {
    if (q == null) return null;
    final out = <String, dynamic>{};
    q.forEach((k, v) {
      if (v != null && '$v'.isNotEmpty) out[k] = v;
    });
    return out;
  }
}

/// Una imagen para subir: bytes en memoria (de la cámara o la galería).
class UploadImage {
  const UploadImage({required this.bytes, required this.filename});
  final Uint8List bytes;
  final String filename;

  String get mimeSubtype {
    final ext = filename.split('.').last.toLowerCase();
    return switch (ext) {
      'png' => 'png',
      'webp' => 'webp',
      'heic' => 'heic',
      _ => 'jpeg',
    };
  }

  MultipartFile toMultipart() =>
      MultipartFile.fromBytes(bytes, filename: filename, contentType: DioMediaType('image', mimeSubtype));
}
