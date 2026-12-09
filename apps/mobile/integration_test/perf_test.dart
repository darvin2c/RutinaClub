// Perfil de rendimiento: los momentos con más movimiento, medidos cuadro a cuadro en modo profile
// contra la API real con el seed demo. Resultados y cómo leerlos en docs/ux/rendimiento.md.
//
//   flutter drive --profile --driver=test_driver/perf_driver.dart \
//     --target=integration_test/perf_test.dart --dart-define=API_URL=http://10.0.2.2:8787
//
// Deja una sesión de entrenamiento empezada en la demo de Lucía.
import 'package:easygym/app.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/core/storage/stores.dart';
import 'package:easygym/data/repositories.dart';
import 'package:easygym/state/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

Future<void> waitFor(WidgetTester tester, Finder finder, {Duration timeout = const Duration(seconds: 20)}) async {
  final end = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().isNotEmpty) return;
  }
  final shown = tester.widgetList<Text>(find.byType(Text)).map((t) => t.data ?? t.textSpan?.toPlainText()).take(25).join(' | ');
  throw TestFailure('No apareció: $finder. En pantalla: $shown');
}

/// Deja correr el tiempo real (los cuadros salen solos con la política "fully live").
Future<void> idle(WidgetTester tester, int ms) => tester.pump(Duration(milliseconds: ms));

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  binding.framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  // Piso del emulador: una pantalla vacía con un indicador girando. Lo que cueste esto lo cuesta
  // cualquier app Flutter en este emulador (la GPU va traducida al anfitrión).
  testWidgets('línea base del emulador', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: Center(child: CircularProgressIndicator()))));
    await idle(tester, 500);
    await binding.watchPerformance(() => idle(tester, 4000), reportKey: 'linea_base');
  });

  testWidgets('rendimiento de los momentos con más movimiento', (tester) async {
    await initializeDateFormatting('es_PE');
    Intl.defaultLocale = 'es_PE';
    // Entra con la API antes de abrir la app: lo que se mide empieza en Hoy.
    final api = ApiClient(baseUrl: apiUrl);
    final token = await AuthRepository(api).signIn(email: 'lucia@demo.pe', password: 'demo1234');
    final services = Services(api: api, secure: MemoryStore({'auth.token': token}), local: MemoryStore());
    await tester.pumpWidget(
      ProviderScope(
        retry: (_, _) => null,
        overrides: [servicesProvider.overrideWithValue(services)],
        child: const EasyGymApp(),
      ),
    );

    // Entrada a Hoy: esqueleto, cascada, anillo y números que ruedan.
    debugPrint('perf: hoy_entrada');
    await binding.watchPerformance(() async {
      await waitFor(tester, find.byKey(const Key('workout-card')));
      await idle(tester, 2500);
    }, reportKey: 'hoy_entrada');

    // Hoy: scroll con el parallax de la tarjeta y el vidrio de la barra.
    debugPrint('perf: hoy_scroll');
    await binding.watchPerformance(() async {
      for (var i = 0; i < 2; i++) {
        await tester.fling(find.byType(Scrollable).first, const Offset(0, -700), 1800);
        await idle(tester, 900);
        await tester.fling(find.byType(Scrollable).first, const Offset(0, 700), 1800);
        await idle(tester, 900);
      }
    }, reportKey: 'hoy_scroll');

    // Cambio de organización: la paleta completa se interpola (claro → oscuro y vuelta).
    debugPrint('perf: cambio_organizacion');
    await binding.watchPerformance(() async {
      for (final org in ['Coach Karla', 'Gym Titan']) {
        await tester.tap(find.byKey(const Key('org-chip')));
        await waitFor(tester, find.text('Tus organizaciones'));
        await idle(tester, 700);
        await tester.tap(find.text(org).last);
        await idle(tester, 1600);
      }
    }, reportKey: 'cambio_organizacion');

    // Pestañas: el indicador con resorte y la entrada de cada pantalla.
    debugPrint('perf: pestanas');
    await binding.watchPerformance(() async {
      for (final tab in ['Entreno', 'Comer', 'Progreso', 'Mensajes', 'Hoy']) {
        await tester.tap(find.text(tab).last);
        await idle(tester, 1400);
      }
    }, reportKey: 'pestanas');

    // Avisos: transición, lista en cascada y vuelta.
    debugPrint('perf: avisos');
    await binding.watchPerformance(() async {
      await tester.tap(find.byKey(const Key('bell-button')));
      await waitFor(tester, find.byKey(const Key('inbox-list')));
      await idle(tester, 1500);
      await tester.tap(find.byTooltip('Volver').last);
      await idle(tester, 800);
    }, reportKey: 'avisos');

    // Ficha del ejercicio: hoja con la malla viva, cascada y scroll.
    await tester.tap(find.text('Entreno').last);
    await idle(tester, 1500);
    debugPrint('perf: ficha_ejercicio');
    await binding.watchPerformance(() async {
      await tester.tap(find.byIcon(Icons.info_outline_rounded).first);
      await waitFor(tester, find.byKey(const Key('exercise-detail')));
      await idle(tester, 1200);
      await tester.fling(find.byKey(const Key('exercise-detail')), const Offset(0, -900), 2000);
      await idle(tester, 1200);
      await tester.binding.handlePopRoute(); // atrás de Android cierra la hoja
      await idle(tester, 800);
    }, reportKey: 'ficha_ejercicio');

    // Sesión: Hero de la tarjeta, completar una serie deslizándola y el descanso que respira.
    await tester.tap(find.text('Hoy').last);
    await idle(tester, 1500);
    debugPrint('perf: sesion_serie_descanso');
    await binding.watchPerformance(() async {
      await tester.tap(find.byKey(const Key('start-workout')));
      await waitFor(tester, find.byKey(const Key('session-list')));
      await idle(tester, 1200);
      // La primera serie pendiente: la sesión puede venir retomada con alguna ya hecha.
      final done = find.byWidgetPredicate(
        (w) =>
            w.key is ValueKey<String> &&
            (w.key! as ValueKey<String>).value.startsWith('done-') &&
            '${(w as dynamic).label}'.startsWith('Marcar'),
      );
      await waitFor(tester, done);
      await idle(tester, 800);
      // Desliza la serie a la derecha (el otro gesto para completarla): se mide también el resorte.
      final check = tester.getCenter(done.hitTestable().first);
      await tester.timedDragFrom(Offset(60, check.dy), const Offset(260, 0), const Duration(milliseconds: 380));
      await waitFor(tester, find.byKey(const Key('rest-bar')));
      await idle(tester, 3000);
      await tester.tap(find.byKey(const Key('skip-rest')));
      await idle(tester, 1000);
    }, reportKey: 'sesion_serie_descanso');
  });
}
