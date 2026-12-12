import 'dart:io';
import 'dart:ui' as ui;

import 'package:easygym/app.dart';
import 'package:flutter/rendering.dart' show OffsetLayer;
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Capturas del pulido (docs/app-ia/pulido/): la app con sus fuentes reales a 412 dp, a 360 dp con
/// la letra al 130 % y en oscuro. Solo corre con `--dart-define=CAPTURAS=true` y escribe en
/// `CAPTURAS_DIR` (por omisión `build/capturas`).
const _on = bool.fromEnvironment('CAPTURAS');
final _dir = Platform.environment['CAPTURAS_DIR'] ?? 'build/capturas';

Future<void> _snap(WidgetTester tester, String name) async {
  await settle(tester, 30);
  // De paso, los botones que TalkBack no puede tocar en esta pantalla.
  final dead = deadButtons(tester);
  if (dead.isNotEmpty) debugPrint('A11Y> $name: ${dead.join(' | ')}');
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

/// En las capturas, un desborde no corta el recorrido: queda a la vista (la franja amarilla y
/// negra) y lo atrapan pulido_test y la suite con PULIDO=true.
void _keepGoingOnOverflow() {
  final original = FlutterError.onError;
  FlutterError.onError = (d) {
    if (d.exceptionAsString().contains('overflowed')) return;
    original?.call(d);
  };
  addTearDown(() => FlutterError.onError = original);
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
    // Por su cuenta y en la entrada manda el tema del teléfono (la marca de Rutina Club).
    void systemDark(WidgetTester tester) {
      if (!dark) return;
      tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    }

    testWidgets('entrada $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      systemDark(tester);
      await pumpApp(tester, demoApi(), signedIn: false, size: size, textScale: scale);
      await _snap(tester, 'entrada-inicio-$tag');
      await tap(tester, find.byKey(const Key('go-start')));
      await _snap(tester, 'entrada-caminos-$tag');
      sem.dispose();
    });

    testWidgets('directo $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      systemDark(tester);
      await pumpApp(tester, directApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'directo-hoy-$tag');
      await go(tester, '/profesionales?joint=rodilla', push: false);
      await _snap(tester, 'directo-catalogo-$tag');
      await go(tester, '/profesional/karla');
      await _snap(tester, 'directo-perfil-$tag');
      await tap(tester, find.byKey(const Key('profile-hire')));
      await _snap(tester, 'directo-contratar-$tag');
      sem.dispose();
    });

    testWidgets('profesional $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      await pumpApp(tester, proApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'pro-inicio-$tag');
      await go(tester, '/pro/solicitud/hr-andrea');
      await _snap(tester, 'pro-solicitud-$tag');
      await go(tester, '/pro/plan');
      await _snap(tester, 'pro-mi-plan-$tag');
      await go(tester, '/pro/perfil-publico');
      await _snap(tester, 'pro-perfil-publico-$tag');
      await go(tester, '/pro', push: false);
      await tap(tester, find.byKey(const Key('deck-open')));
      await _snap(tester, 'pro-propuesta-$tag');
      await go(tester, '/pro', push: false);
      await tap(tester, find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('idea-')).first);
      await _snap(tester, 'pro-hilo-$tag');
      await go(tester, '/pro/clientes', push: false);
      await _snap(tester, 'pro-clientes-$tag');
      await go(tester, '/pro/cliente/lucia?nombre=Lucía Fernández');
      await _snap(tester, 'pro-ficha-$tag');
      await go(tester, '/pro/mensajes', push: false);
      await _snap(tester, 'pro-mensajes-$tag');
      await go(tester, '/pro/mensajes/lucia');
      await _snap(tester, 'pro-chat-$tag');
      await go(tester, '/pro/biblioteca', push: false);
      await _snap(tester, 'pro-biblioteca-$tag');
      sem.dispose();
    });

    testWidgets('cliente $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      await pumpApp(tester, clientApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'cliente-hoy-$tag');
      await go(tester, '/entreno', push: false);
      await _snap(tester, 'cliente-entreno-$tag');
      await go(tester, '/hoy', push: false);
      await tap(tester, find.byKey(const Key('start-workout')));
      await _snap(tester, 'cliente-sesion-$tag');
      await go(tester, '/comer', push: false);
      await _snap(tester, 'cliente-comer-$tag');
      await go(tester, '/comer/foto');
      await _snap(tester, 'cliente-foto-$tag');
      await go(tester, '/progreso', push: false);
      await _snap(tester, 'cliente-progreso-$tag');
      await go(tester, '/progreso/checkin');
      await _snap(tester, 'cliente-checkin-$tag');
      await go(tester, '/mensajes', push: false);
      await _snap(tester, 'cliente-mensajes-$tag');
      sem.dispose();
    });
  }
}
