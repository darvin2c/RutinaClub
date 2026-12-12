import 'package:easygym/app.dart';
import 'package:easygym/ui/direct/coach_screen.dart' show CoachScreen;
import 'package:easygym/ui/progress/progress_tab.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart' show directApi;

String _path(WidgetTester tester) =>
    ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider).routerDelegate.currentConfiguration.uri.path;

Future<void> _go(WidgetTester tester, String path) async {
  ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider).push(path);
  await settle(tester, 8);
}

/// Andrea por su cuenta, con su suscripción en [status] y la prueba hasta [ends].
FakeApi _api({String status = 'trial', DateTime? ends}) {
  final end = ends ?? DateTime.now().add(const Duration(days: 9));
  return directApi()
    ..on('GET', '/api/me/subscription', (_) => {'status': status, 'trialEndsAt': end.toIso8601String()})
    ..on('GET', '/api/me/coach', (_) => {'adjustments': <Object>[], 'declined': <Object>[]});
}

void main() {
  group('directo', () {
    testWidgets('Progreso es pestaña; Buscar un profesional queda en Hoy', (tester) async {
      await pumpApp(tester, _api());
      expect(find.byKey(const Key('tab-/profesionales')), findsNothing);
      await tester.tap(find.byKey(const Key('tab-/progreso')));
      await settle(tester, 8);
      expect(find.byType(ProgressTab), findsOneWidget);
      await tester.tap(find.byKey(const Key('tab-/hoy')));
      await settle(tester, 8);
      await tester.scrollUntilVisible(find.byKey(const Key('today-find-pro')), 300, scrollable: find.byType(Scrollable).first);
      // Fuera de la barra de vidrio, que queda encima del final de la lista.
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -400));
      await settle(tester, 4);
      await tester.tap(find.byKey(const Key('today-find-pro')));
      await settle(tester, 8);
      expect(_path(tester), '/profesionales');
    });

    testWidgets('Mi cuenta dice cuántos días de prueba quedan y abre Mi suscripción', (tester) async {
      await pumpApp(tester, _api());
      await _go(tester, '/perfil');
      expect(find.textContaining('WhatsApp'), findsNothing, reason: 'no hay entrenador que le escriba');
      await tester.scrollUntilVisible(find.byKey(const Key('go-subscription')), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('Prueba gratis · quedan 9 días'), findsOneWidget);
      await reveal(tester, find.byKey(const Key('go-catalog')));
      expect(find.byKey(const Key('go-catalog')), findsOneWidget);
      await tapIn(tester, find.byKey(const Key('go-subscription')));
      await settle(tester, 8);
      expect(find.byKey(const Key('subscription-trial')), findsOneWidget);
      expect(find.text('Te quedan 9 días'), findsOneWidget);
      expect(find.text('Seguir con mi entrenador IA'), findsOneWidget);
      expect(find.textContaining('S/'), findsNothing, reason: 'sin montos');
    });

    testWidgets('prueba vencida: el plan sigue siendo suyo y el entrenador IA queda en pausa', (tester) async {
      await pumpApp(tester, _api(status: 'lapsed', ends: DateTime.now().subtract(const Duration(days: 2))));
      await _go(tester, '/suscripcion');
      expect(find.byKey(const Key('subscription-lapsed')), findsOneWidget);
      expect(find.text('Tu prueba terminó'), findsOneWidget);
      expect(find.text('Tu rutina y tu dieta'), findsOneWidget);
      expect(find.text('EN PAUSA'), findsWidgets, reason: 'la tarjeta');
      await tester.scrollUntilVisible(find.text('Conversar cuando lo necesites'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('EN PAUSA'), findsWidgets, reason: 'y lo del entrenador IA');
      expect(find.text('CON TU ENTRENADOR IA'), findsOneWidget);
      expect(find.byKey(const Key('subscription-cta')), findsOneWidget);
    });

    testWidgets('activa: sin cuenta regresiva, con Ver planes', (tester) async {
      await pumpApp(tester, _api(status: 'active'));
      await _go(tester, '/suscripcion');
      expect(find.text('Tu entrenador IA está contigo'), findsOneWidget);
      expect(find.text('Ver planes'), findsOneWidget);
    });

    testWidgets('Entreno: el plan es de su entrenador IA, no «Con» ella misma', (tester) async {
      final plan = fixture('plan') as Map<String, dynamic>;
      (plan['routine'] as Map<String, dynamic>)['createdBy'] = {'id': 'andrea', 'name': 'Andrea Quispe', 'kind': 'ai'};
      await pumpApp(tester, _api()..on('GET', '/api/me/plan', (_) => plan));
      await tester.tap(find.byKey(const Key('tab-/entreno')));
      await settle(tester, 8);
      expect(find.text('Con tu entrenador IA'), findsOneWidget);
      expect(find.text('Con Andrea Quispe'), findsNothing);
    });

    testWidgets('Entreno y Hoy sin plan: lo arma su entrenador IA, nadie se lo «asignará»', (tester) async {
      final plan = fixture('plan') as Map<String, dynamic>
        ..['routine'] = null
        ..['diet'] = null;
      final api = _api()
        ..on('GET', '/api/me/plan', (_) => plan)
        ..on('POST', '/api/me/coach/plan', (_) => const FakeResponse(202, {'threadId': 'coach', 'runId': 'r1'}))
        ..on('GET', '/api/me/coach/messages', (_) => <Object>[])
        ..on('GET', '/api/me/coach/stream', (_) => FakeRaw('retry: 600000\n\n'))
        // Nada comido aún: la tarjeta de comida muestra el plato vacío con su explicación.
        ..on('GET', '/api/food-logs', (r) => {
          ...(fixture('food_day') as Map<String, dynamic>),
          'entries': <Object>[],
          'totals': {'kcal': 0, 'proteinG': 0, 'carbsG': 0, 'fatG': 0},
          'targets': null,
        });
      await pumpApp(tester, api);
      await tester.scrollUntilVisible(find.textContaining('Tu entrenador IA la arma con tu ficha'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('te la asignará'), findsNothing);
      expect(find.textContaining('Tu entrenador IA la arma con tu ficha'), findsOneWidget);
      await tester.tap(find.byKey(const Key('tab-/entreno')));
      await settle(tester, 8);
      expect(find.textContaining('te la asignará'), findsNothing);
      await tester.tap(find.byKey(const Key('direct-make-routine')));
      await settle(tester, 8);
      expect(api.calls('POST', '/api/me/coach/plan'), hasLength(1));
      expect(find.byType(CoachScreen), findsOneWidget);
    });

    testWidgets('check-in y Progreso: su entrenador IA, no «tu equipo»; vencida, no promete ajustes', (tester) async {
      final api = _api()..on('GET', '/api/checkins', (_) => <Object>[]);
      await pumpApp(tester, api);
      await tester.tap(find.byKey(const Key('tab-/progreso')));
      await settle(tester, 8);
      await tester.scrollUntilVisible(find.textContaining('Tu entrenador IA ajusta tu plan con eso'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('Tu equipo'), findsNothing);
      await _go(tester, '/progreso/checkin');
      expect(find.text('Cómo vas esta semana. Tu entrenador IA ajusta tu plan con esto.'), findsOneWidget);
    });

    testWidgets('check-in con la prueba vencida: lo verá en su progreso', (tester) async {
      await pumpApp(tester, _api(status: 'lapsed', ends: DateTime.now().subtract(const Duration(days: 2))));
      await _go(tester, '/progreso/checkin');
      expect(find.text('Cómo vas esta semana. Lo verás en tu progreso.'), findsOneWidget);
    });

    testWidgets('ficha: elegir la fecha después de escribir el peso no vuelve a abrir el teclado', (tester) async {
      final api = _api()
        ..on('GET', '/api/me/profile/questions', (_) => [
          {
            'key': 'cuerpo', 'index': 1, 'total': 1, 'title': 'Tus datos', 'hint': null,
            'fields': [
              {'key': 'weightKg', 'kind': 'number', 'label': 'Peso (kg)', 'optional': false},
              {'key': 'birthDate', 'kind': 'text', 'label': 'Fecha de nacimiento', 'optional': false},
            ],
          },
        ]);
      await pumpApp(tester, api);
      await _go(tester, '/ficha');
      await tester.tap(find.byKey(const Key('input-weightKg')));
      await tester.enterText(find.byKey(const Key('input-weightKg')), '64');
      await tester.pump();
      await tapIn(tester, find.byKey(const Key('input-birthDate')));
      await settle(tester, 4);
      await tester.tap(find.descendant(of: find.byType(DatePickerDialog), matching: find.byType(TextButton)).last);
      await settle(tester, 4);
      final weight = tester.widget<EditableText>(find.descendant(of: find.byKey(const Key('input-weightKg')), matching: find.byType(EditableText)));
      expect(weight.focusNode.hasFocus, isFalse, reason: 'el foco no vuelve al peso: el teclado taparía lo que sigue');
    });
  });
}
