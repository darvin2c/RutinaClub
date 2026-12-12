import 'dart:io';
import 'dart:ui' as ui;

import 'package:easygym/app.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/harness.dart';
import 'support/phase4.dart';

/// Capturas del pulido (docs/app-ia/pulido/): la app con sus fuentes reales a 412 dp, a 360 dp con
/// la letra al 130 % y en oscuro. Solo corre con `--dart-define=CAPTURAS=true` y escribe en
/// `CAPTURAS_DIR` (por omisión `build/capturas`).
const _on = bool.fromEnvironment('CAPTURAS');
final _dir = Platform.environment['CAPTURAS_DIR'] ?? 'build/capturas';

Future<void> _snap(WidgetTester tester, String name) async {
  await settle(tester, 30);
  await tester.runAsync(() async {
    final view = tester.binding.renderViews.first;
    final layer = view.debugLayer! as OffsetLayer;
    // La capa de la vista ya viene en píxeles físicos (lógicos × devicePixelRatio).
    final size = view.size * tester.view.devicePixelRatio;
    final image = await layer.toImage(Offset.zero & size);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    final f = File('$_dir/$name.png')..createSync(recursive: true);
    f.writeAsBytesSync(png!.buffer.asUint8List());
  });
}

void main() {
  setUpAll(() async {
    await initFormats();
    if (_on) await loadAppFonts();
  });

  Future<void> go(WidgetTester tester, String path, {bool push = true}) async {
    final r = ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);
    push ? r.push(path) : r.go(path);
    await settle(tester);
  }

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tester.ensureVisible(f);
    await settle(tester, 4);
    await tester.tap(f, warnIfMissed: false);
    await settle(tester);
  }

  for (final (tag, size, scale, dark) in [
    ('412', const Size(412, 915), 1.0, false),
    ('360-130', const Size(360, 740), 1.3, false),
    ('412-oscuro', const Size(412, 915), 1.0, true),
  ]) {
    testWidgets('directo $tag', skip: !_on, (tester) async {
      await pumpApp(tester, directApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'directo-hoy-$tag');
      await go(tester, '/profesionales?joint=rodilla', push: false);
      await _snap(tester, 'directo-catalogo-$tag');
      await go(tester, '/profesional/karla');
      await _snap(tester, 'directo-perfil-$tag');
      await tap(tester, find.byKey(const Key('profile-hire')));
      await _snap(tester, 'directo-contratar-$tag');
    });

    testWidgets('profesional $tag', skip: !_on, (tester) async {
      await pumpApp(tester, proApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'pro-inicio-$tag');
      await go(tester, '/pro/solicitud/hr-andrea');
      await _snap(tester, 'pro-solicitud-$tag');
      await go(tester, '/pro/plan');
      await _snap(tester, 'pro-mi-plan-$tag');
      await go(tester, '/pro/perfil-publico');
      await _snap(tester, 'pro-perfil-publico-$tag');
    });
  }
}
