// Punta a punta contra la API real con el seed demo (`pnpm db:seed --demo`).
//
//   flutter test integration_test/app_test.dart --dart-define=API_URL=http://10.0.2.2:8787
//
// Cambia datos de la demo de Lucía: deja una sesión de entrenamiento, un registro de comida
// por foto y un mensaje.
import 'dart:ui' as ui;

import 'package:easygym/app.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/core/storage/stores.dart';
import 'package:easygym/core/theme/app_theme.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/food/photo_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

/// Una "foto" de un plato dibujada en el momento (PNG), para no depender de la cámara.
Future<UploadImage> platePhoto() async {
  final rec = ui.PictureRecorder();
  final c = Canvas(rec);
  c.drawRect(const Rect.fromLTWH(0, 0, 800, 600), Paint()..color = const Color(0xffd9cbb3));
  c.drawCircle(const Offset(400, 310), 250, Paint()..color = const Color(0xfff4f1ea));
  c.drawCircle(const Offset(320, 280), 90, Paint()..color = const Color(0xfffbfaf6));
  c.drawRRect(RRect.fromLTRBR(420, 220, 570, 254, const Radius.circular(16)), Paint()..color = const Color(0xff6b3519));
  c.drawRRect(RRect.fromLTRBR(300, 420, 420, 442, const Radius.circular(8)), Paint()..color = const Color(0xffe9b44c));
  final img = await rec.endRecording().toImage(800, 600);
  final data = await img.toByteData(format: ui.ImageByteFormat.png);
  return UploadImage(bytes: data!.buffer.asUint8List(), filename: 'plato.png');
}

Future<void> waitFor(WidgetTester tester, Finder finder, {Duration timeout = const Duration(seconds: 20)}) async {
  final end = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (finder.evaluate().isNotEmpty) {
      // Deja terminar la animación de entrada (hojas, transiciones).
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(milliseconds: 100));
      return;
    }
  }
  throw TestFailure('No apareció: $finder');
}

Future<void> scrollTo(WidgetTester tester, Finder finder, Key list) async {
  await tester.scrollUntilVisible(
    finder,
    200,
    scrollable: find.descendant(of: find.byKey(list), matching: find.byType(Scrollable)).first,
  );
  await tester.pump(const Duration(milliseconds: 300));
}

/// Mantiene presionado [finder] (el ✓ de una serie se completa así).
Future<void> hold(WidgetTester tester, Finder finder, {Duration duration = const Duration(milliseconds: 700)}) async {
  final g = await tester.startGesture(tester.getCenter(finder));
  for (var t = Duration.zero; t < duration; t += const Duration(milliseconds: 50)) {
    await tester.pump(const Duration(milliseconds: 50));
  }
  await g.up();
  await tester.pump();
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Lucía: entra, entrena, registra un plato por foto, escribe y cambia de organización', (tester) async {
    await initializeDateFormatting('es_PE');
    Intl.defaultLocale = 'es_PE';
    final services = Services(api: ApiClient(baseUrl: apiUrl), secure: MemoryStore(), local: MemoryStore());
    final photo = await platePhoto();
    await tester.pumpWidget(
      ProviderScope(
        retry: (_, _) => null,
        overrides: [
          servicesProvider.overrideWithValue(services),
          pickImageProvider.overrideWithValue((_) async => photo),
        ],
        child: const EasyGymApp(),
      ),
    );

    // Entrar.
    await waitFor(tester, find.byKey(const Key('login-email')));
    await tester.enterText(find.byKey(const Key('login-email')), 'lucia@demo.pe');
    await tester.enterText(find.byKey(const Key('login-password')), 'demo1234');
    await tester.tap(find.byKey(const Key('login-submit')));
    await waitFor(tester, find.text('Hola, Lucía'));
    expect(find.text('Gym Titan'), findsOneWidget);
    await waitFor(tester, find.byKey(const Key('workout-card')));
    expect(find.text('Dieta de hoy'), findsOneWidget);

    // Entrenar: marca la primera serie y termina.
    await tester.tap(find.byKey(const Key('start-workout')));
    await waitFor(tester, find.byKey(const Key('session-list')));
    final done = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('done-'));
    await waitFor(tester, done);
    await hold(tester, done.first);
    await waitFor(tester, find.byKey(const Key('rest-bar')));
    await tester.tap(find.byKey(const Key('skip-rest')));
    await tester.pump(const Duration(seconds: 1));
    await scrollTo(tester, find.byKey(const Key('finish-workout')), const Key('session-list'));
    await tester.tap(find.byKey(const Key('finish-workout')));
    await waitFor(tester, find.text('Terminar'));
    await tester.tap(find.text('Terminar'));
    await waitFor(tester, find.text('¡Sesión terminada!'));
    expect(find.textContaining('Quedó guardada en el teléfono'), findsNothing, reason: 'con red se envía al toque');
    await tester.tap(find.text('Listo'));
    await waitFor(tester, find.text('Hola, Lucía'));
    // Al volver, Hoy se recarga (plan y racha): se espera a que se asiente.
    await waitFor(tester, find.byKey(const Key('workout-card')));
    await tester.pump(const Duration(seconds: 2));

    // Foto del plato: modo demostración sin claves de IA.
    await tester.ensureVisible(find.byKey(const Key('photo-button')));
    await tester.pump(const Duration(milliseconds: 700));
    await tester.tap(find.byKey(const Key('photo-button')));
    await waitFor(tester, find.byKey(const Key('photo-gallery')));
    await tester.tap(find.byKey(const Key('photo-gallery')));
    await waitFor(tester, find.byKey(const Key('photo-result')));
    expect(find.byKey(const Key('demo-mode')), findsOneWidget);
    await scrollTo(tester, find.byKey(const Key('photo-confirm')), const Key('photo-result'));
    await tester.tap(find.byKey(const Key('photo-confirm')));
    await waitFor(tester, find.byKey(const Key('luna-message')));
    await tester.tap(find.text('Listo'));
    await waitFor(tester, find.text('Hola, Lucía'));

    // Mensajes.
    await tester.tap(find.text('Mensajes'));
    await waitFor(tester, find.byKey(const Key('message-input')));
    await waitFor(tester, find.byKey(const Key('whatsapp')));
    final text = 'Prueba de la app ${DateTime.now().millisecondsSinceEpoch}';
    await tester.enterText(find.byKey(const Key('message-input')), text);
    await tester.tap(find.byKey(const Key('message-send')));
    await waitFor(tester, find.text(text));

    // Progreso.
    await tester.tap(find.text('Progreso'));
    await waitFor(tester, find.byKey(const Key('weight-card')));

    // Cambiar a Coach Karla: marca rosada en modo oscuro.
    await tester.tap(find.byKey(const Key('org-chip')));
    await waitFor(tester, find.text('Coach Karla'));
    await tester.tap(find.text('Coach Karla').last);
    await tester.pump(const Duration(seconds: 1));
    final ctx = tester.element(find.byKey(const Key('org-chip')));
    expect(Theme.of(ctx).brightness, Brightness.dark);
    expect(BrandColors.read(ctx).fill, hexColor('#db2777'));
  });
}
