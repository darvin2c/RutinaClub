import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/services.dart';

/// Si el teléfono deja mostrar avisos de la app.
enum PushPermission {
  /// Aún no se preguntó: se puede pedir con el diálogo del sistema.
  ask,
  granted,

  /// Negado una vez: Android 13+ deja volver a preguntar.
  denied,

  /// Negado para siempre: solo se cambia en los ajustes de Android.
  blocked,
}

/// Los avisos push del sistema (FCM). Sin `google-services.json` la app compila igual y esto queda
/// en [NoPush]: la bandeja y los avisos dentro de la app siguen funcionando.
abstract class PushService {
  bool get available;

  Future<PushPermission> permission();

  /// Muestra el diálogo del sistema (Android 13+). Devuelve cómo quedó.
  Future<PushPermission> request();

  Future<void> openSettings();

  Future<String?> token();

  Stream<String> get tokenRefresh;

  /// Los `data` de los avisos tocados (con la app cerrada o en segundo plano).
  Stream<Map<String, String>> get opened;

  /// El aviso que abrió la app desde cero, si hubo.
  Future<Map<String, String>?> initialOpened();
}

class NoPush implements PushService {
  const NoPush();
  @override
  bool get available => false;
  @override
  Future<PushPermission> permission() async => PushPermission.blocked;
  @override
  Future<PushPermission> request() async => PushPermission.blocked;
  @override
  Future<void> openSettings() async {}
  @override
  Future<String?> token() async => null;
  @override
  Stream<String> get tokenRefresh => const Stream.empty();
  @override
  Stream<Map<String, String>> get opened => const Stream.empty();
  @override
  Future<Map<String, String>?> initialOpened() async => null;
}

class FirebasePush implements PushService {
  FirebasePush._();

  static const _settings = MethodChannel('rutinaclub/avisos');

  /// Inicia Firebase; si falta la configuración del proyecto devuelve [NoPush].
  static Future<PushService> start() async {
    try {
      await Firebase.initializeApp().timeout(const Duration(seconds: 5));
      return FirebasePush._();
    } catch (_) {
      return const NoPush();
    }
  }

  FirebaseMessaging get _m => FirebaseMessaging.instance;

  @override
  bool get available => true;

  static PushPermission _of(AuthorizationStatus s) => switch (s) {
        AuthorizationStatus.authorized || AuthorizationStatus.provisional => PushPermission.granted,
        AuthorizationStatus.notDetermined => PushPermission.ask,
        AuthorizationStatus.denied => PushPermission.denied,
        AuthorizationStatus.deniedPermanently => PushPermission.blocked,
      };

  @override
  Future<PushPermission> permission() async => _of((await _m.getNotificationSettings()).authorizationStatus);

  @override
  Future<PushPermission> request() async => _of((await _m.requestPermission()).authorizationStatus);

  @override
  Future<void> openSettings() async {
    try {
      await _settings.invokeMethod<bool>('openSettings');
    } catch (_) {}
  }

  // `register()`/`onRegistered` entregan el ID de instalación (FID) para el envío directo nuevo;
  // la API manda por FCM HTTP v1 a un token de registro, que es lo que dan estos dos.
  @override
  Future<String?> token() async {
    try {
      // ignore: deprecated_member_use
      return await _m.getToken();
    } catch (_) {
      return null; // Sin Google Play o sin red: se intenta de nuevo al volver.
    }
  }

  @override
  // ignore: deprecated_member_use
  Stream<String> get tokenRefresh => _m.onTokenRefresh;

  static Map<String, String> _data(RemoteMessage m) => {for (final e in m.data.entries) e.key: '${e.value}'};

  @override
  Stream<Map<String, String>> get opened => FirebaseMessaging.onMessageOpenedApp.map(_data);

  @override
  Future<Map<String, String>?> initialOpened() async {
    final m = await _m.getInitialMessage();
    return m == null ? null : _data(m);
  }
}
