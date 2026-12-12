// La app del profesional sobre la API simulada con respuestas reales (test/fixtures/api/pro, de la
// semilla demo) y los repositorios de producción: lo que pro_test prueba con los falsos, aquí con
// lo que de verdad manda y recibe la API.
import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/pro_api.dart';

void main() {
  setUpAll(initFormats);

  // El día en que se grabaron las respuestas.
  final today = DateTime(2026, 12, 12, 9, 30);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);
  String path(WidgetTester tester) => router(tester).state.uri.toString();

  Future<void> open(WidgetTester tester, Finder f) async {
    await tapIn(tester, f);
    await settle(tester, 30);
  }

  group('Inicio', () {
    testWidgets('el saludo, las ideas, el mazo de propuestas y quién necesita atención', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final api = realProApi();
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        expect(find.text('¿Qué armamos hoy,\nKarla?'), findsOneWidget);
        // Las ideas: los check-ins que esperan revisión.
        expect(find.text('Lucía envió su check-in'), findsOneWidget);
        expect(find.text('Sofía envió su check-in'), findsOneWidget);
        // El mazo: 6 propuestas, arriba la de Lucía con el antes y el después.
        expect(find.text('1 DE 6'), findsOneWidget);
        expect(find.text('Lleva 3 semanas con 12.5 kg × 10 en press inclinado con mancuernas.'), findsOneWidget);
        expect(find.textContaining('Press de banca plano con mancuernas'), findsOneWidget);
        // Atención: 8 avisos de 4 personas, uno por persona.
        await reveal(tester, find.text('NECESITAN ATENCIÓN · 4'));
        expect(find.text('NECESITAN ATENCIÓN · 4'), findsOneWidget);
        expect(find.text('No registra comidas hace 3 días · y 1 cosa más'), findsOneWidget);
        expect(find.text('Su membresía vence el 15 dic · y 1 cosa más'), findsOneWidget);
        expect(api.calls('GET', '/api/ai/inbox'), hasLength(1));
      });
    });

    testWidgets('su ficha: el resumen y los check-ins de Lucía', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final api = realProApi();
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        router(tester).push('/pro/cliente/$luciaId?nombre=Lucía Fernández');
        await settle(tester, 30);
        await reveal(tester, find.byKey(const Key('progress-summary')));
        expect(find.byKey(const Key('progress-summary')), findsOneWidget);
        expect(api.calls('GET', '/api/clients/$luciaId/progress/summary').single.query, {'weeks': '4'});
        expect(api.calls('GET', '/api/checkins').single.query, {'clientId': luciaId});
      });
    });

    testWidgets('aprobar del mazo: la API recibe una sola aprobación y el mazo sigue con la siguiente', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final api = realProApi();
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        await open(tester, find.byKey(const Key('deck-approve')));
        final approve = api.calls('POST', '/api/ai/proposals/$luciaProposal/approve').single;
        expect((approve.json['idempotencyKey'] as String?)?.isNotEmpty, isTrue, reason: 'reintentar no aprueba dos veces');
        expect(approve.json.containsKey('clientNote'), isFalse, reason: 'sin nota no manda nota');
        expect(find.text('Aprobado: Lucía ya lo ve.'), findsOneWidget);
        // Lo que devuelve la API después: 5 por aprobar y arriba otra.
        expect(find.text('1 DE 5'), findsOneWidget);
        expect(find.text('Lleva 3 semanas con 12.5 kg × 10 en press inclinado con mancuernas.'), findsNothing);
        await tester.pump(const Duration(seconds: 6));
      });
    });

    testWidgets('abrir la propuesta: por qué y en qué se basa; aprobar con una nota para Lucía', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final api = realProApi();
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        await open(tester, find.byKey(const Key('deck-open')));
        expect(path(tester), startsWith('/pro/propuesta/$luciaProposal'));
        expect(find.byKey(const Key('evidence')), findsOneWidget);
        await reveal(tester, find.byKey(const Key('proposal-note')));
        await tester.enterText(find.byKey(const Key('proposal-note')), 'Prueba el plano con buena técnica.');
        await open(tester, find.byKey(const Key('proposal-approve')));
        final approve = api.calls('POST', '/api/ai/proposals/$luciaProposal/approve').single;
        expect(approve.json['clientNote'], 'Prueba el plano con buena técnica.');
        await reveal(tester, find.byKey(const Key('proposal-approved')));
        expect(find.byKey(const Key('proposal-approved')), findsOneWidget);
        await tester.pump(const Duration(seconds: 6));
      });
    });
  });

  testWidgets('Clientes: los cuatro de Karla con el estado que da la API', (tester) async {
    await withClock(Clock.fixed(today), () async {
      final api = realProApi();
      await pumpApp(tester, api, withServices: withRealPro);
      await settle(tester, 30);
      await open(tester, find.text('Clientes'));
      for (final name in ['Ana Paredes', 'Lucía Fernández', 'Milagros Chávez', 'Sofía Rojas']) {
        await reveal(tester, find.text(name));
        expect(find.text(name), findsWidgets, reason: name);
      }
      // El porqué de cada estado lo escribe la API (#58): Ana necesita atención, Sofía tiene una propuesta.
      await reveal(tester, find.text('No registra comidas hace 3 días'));
      expect(find.text('No registra comidas hace 3 días'), findsOneWidget);
      await reveal(tester, find.text('Cambiar sentadilla con barra por sentadilla con mancuernas'));
      expect(find.text('Cambiar sentadilla con barra por sentadilla con mancuernas'), findsOneWidget);
      expect(api.calls('GET', '/api/clients'), isNotEmpty);
    });
  });

  testWidgets('Biblioteca: los ejercicios del catálogo y los alimentos de a 30, con lo que se busca', (tester) async {
    await withClock(Clock.fixed(today), () async {
      final api = realProApi();
      await pumpApp(tester, api, withServices: withRealPro);
      await settle(tester, 30);
      await open(tester, find.text('Biblioteca'));
      // La respuesta (174 KB, la real) dio la decodifica en otro isolate: necesita tiempo real.
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 500)));
      await settle(tester, 10);
      expect(api.calls('GET', '/api/exercises').single.query, {'limit': '300'});
      expect(find.text('Abdominal con balón medicinal'), findsOneWidget, reason: 'el primero del catálogo');
      await tester.enterText(find.byKey(const Key('library-search')), 'press inclinado');
      await settle(tester, 6);
      expect(find.text('Press inclinado con mancuernas'), findsOneWidget);
      expect(find.text('Press inclinado en máquina Smith'), findsOneWidget);
      expect(find.text('Abdominal con balón medicinal'), findsNothing);

      // Alimentos: los pide a la API de a 30, con lo que se escribe.
      await tester.enterText(find.byKey(const Key('library-search')), '');
      await open(tester, find.text('Alimentos'));
      await tester.enterText(find.byKey(const Key('library-search')), 'arroz');
      await tester.pump(const Duration(milliseconds: 400));
      await settle(tester, 10);
      expect(api.calls('GET', '/api/foods').last.query, {'q': 'arroz', 'limit': '30'});
    });
  });

  testWidgets('Crear con IA: el pedido se entiende en la API y el hilo se crea con su cliente y lo que dijo', (tester) async {
    await withClock(Clock.fixed(today), () async {
      final api = realProApi();
      await pumpApp(tester, api, withServices: withRealPro);
      await settle(tester, 30);
      const request = 'Rutina para Sofía, 3 días, empieza de cero. Trabaja de pie todo el día y prefiere máquinas.';
      await tester.enterText(find.byKey(const Key('pro-request')), request);
      await tester.pump();
      await open(tester, find.byKey(const Key('pro-request-action')));
      expect(find.byType(ThreadScreen), findsOneWidget);
      expect(api.calls('POST', '/api/ai/requests/parse').single.json, {'text': request});
      final create = api.calls('POST', '/api/ai/threads').single.json;
      expect(create['kind'], 'routine');
      expect(create['clientId'], sofiaId);
      expect(create['request'], request);
      // Lo que la API entendió viaja con el pedido (se guarda en su ficha).
      expect([for (final f in create['facts'] as List) (f as Map)['field']], containsAll(['daysPerWeek', 'equipment']));
      expect(find.text('Rutina para Sofía'), findsWidgets);
      await tester.pump(const Duration(seconds: 6));
    });
  });
}
