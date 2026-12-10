import 'dart:io';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:package_info_plus/package_info_plus.dart';

/// `RutinaClub/1.2.0 (Android 14; Pixel 7)`: así se reconoce el teléfono en "Sesiones abiertas".
Future<String?> appUserAgent() async {
  try {
    final version = (await PackageInfo.fromPlatform()).version;
    if (Platform.isAndroid) {
      final a = await DeviceInfoPlugin().androidInfo;
      if (!a.isPhysicalDevice) return 'RutinaClub/$version (Android ${a.version.release}; Emulador de Android)';
      final model = a.model.toLowerCase().startsWith(a.manufacturer.toLowerCase()) || a.model.startsWith('Pixel')
          ? a.model
          : '${_cap(a.manufacturer)} ${a.model}';
      return 'RutinaClub/$version (Android ${a.version.release}; $model)';
    }
    if (Platform.isIOS) {
      final i = await DeviceInfoPlugin().iosInfo;
      return 'RutinaClub/$version (iOS ${i.systemVersion}; ${i.modelName})';
    }
  } catch (_) {}
  return null;
}

/// La versión para mostrar ("1.2.0").
Future<String?> appVersion() async {
  try {
    return (await PackageInfo.fromPlatform()).version;
  } catch (_) {
    return null;
  }
}

String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);
