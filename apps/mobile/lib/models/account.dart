import 'json.dart';

/// Una sesión abierta de la cuenta (`GET /api/auth/list-sessions`).
class AccountSession {
  const AccountSession({
    required this.id,
    required this.token,
    required this.userAgent,
    required this.createdAt,
    required this.updatedAt,
  });

  factory AccountSession.fromJson(Json j) => AccountSession(
    id: str(j['id']) ?? '',
    token: str(j['token']) ?? '',
    userAgent: str(j['userAgent']) ?? '',
    createdAt: DateTime.tryParse(str(j['createdAt']) ?? '')?.toLocal() ?? DateTime.now(),
    updatedAt: DateTime.tryParse(str(j['updatedAt']) ?? '')?.toLocal() ?? DateTime.now(),
  );

  final String id;
  final String token;
  final String userAgent;
  final DateTime createdAt;
  final DateTime updatedAt;

  SessionDevice get device => SessionDevice.parse(userAgent);
}

enum DeviceKind { phone, computer, unknown }

/// Qué es una sesión, en palabras: "Pixel 7" · "App en Android 14", "Chrome" · "Panel web en Windows".
class SessionDevice {
  const SessionDevice(this.name, this.detail, this.kind);

  final String name;
  final String detail;
  final DeviceKind kind;

  static SessionDevice parse(String ua) {
    // La app se presenta como RutinaClub/…; las sesiones abiertas antes del cambio de nombre, como
    // easyGym/….
    final app = RegExp(r'^(?:RutinaClub|easyGym)/\S+ \((Android|iOS) ([^;]+); ([^)]+)\)').firstMatch(ua);
    if (app != null) return SessionDevice(app[3]!.trim(), 'App en ${app[1]} ${app[2]!.trim()}', DeviceKind.phone);
    // Versiones viejas de la app (el User-Agent de Dart).
    if (ua.startsWith('Dart/') || ua.startsWith('RutinaClub/') || ua.startsWith('easyGym/')) {
      return const SessionDevice('App Rutina Club', 'Teléfono', DeviceKind.phone);
    }
    if (ua.isEmpty) return const SessionDevice('Dispositivo desconocido', 'Sin datos del navegador', DeviceKind.unknown);
    final browser = ua.contains('Edg/')
        ? 'Edge'
        : ua.contains('OPR/')
        ? 'Opera'
        : ua.contains('Firefox/')
        ? 'Firefox'
        : ua.contains('Chrome/')
        ? 'Chrome'
        : ua.contains('Safari/')
        ? 'Safari'
        : 'Navegador';
    final mobile = ua.contains('Android') || ua.contains('iPhone') || ua.contains('Mobile');
    final os = ua.contains('Windows')
        ? 'Windows'
        : ua.contains('iPhone') || ua.contains('iPad')
        ? 'iPhone'
        : ua.contains('Mac OS')
        ? 'Mac'
        : ua.contains('Android')
        ? 'Android'
        : ua.contains('Linux')
        ? 'Linux'
        : null;
    return SessionDevice(browser, os == null ? 'Panel web' : 'Panel web en $os', mobile ? DeviceKind.phone : DeviceKind.computer);
  }
}
