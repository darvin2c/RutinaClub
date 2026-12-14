import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/pro/api_pro.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/threads.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Retomar lo que quedó a medias: los hilos abiertos con la IA (`GET /api/ai/threads`, abiertos y
/// esperando al cliente) en Inicio y en su lista.
class _Repo extends FakeProRepository {
  _Repo(this.threads);
  final List<OpenThread> threads;
  @override
  Future<List<OpenThread>> openThreads() async => [...threads];
}

Services Function(Services) _with(List<OpenThread> threads) => (b) => Services(
  api: b.api,
  secure: b.secure,
  local: b.local,
  push: b.push,
  pro: _Repo(threads),
  ai: b.ai,
  dictation: b.dictation,
  insights: b.insights,
  catalog: b.catalog,
  billing: b.billing,
  coach: b.coach,
);

void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  group('Para retomar', () {
    testWidgets('Inicio muestra los hilos abiertos con lo que falta y abre el hilo', (tester) async {
      await pumpApp(tester, proApi());
      await scrollTo(tester, find.byKey(const Key('open-threads')), const Key('pro-home'));
      expect(find.text('PARA RETOMAR · 3'), findsOneWidget);
      expect(find.text('Rutina para Sofía'), findsOneWidget);
      expect(find.textContaining('Borrador listo · versión 2', findRichText: true), findsOneWidget);
      expect(find.textContaining('Esperando a Milagros', findRichText: true), findsOneWidget);
      expect(find.textContaining('Sin terminar · hace 2 días', findRichText: true), findsOneWidget);
      // Tres o menos: sin «Ver los N».
      expect(find.byKey(const Key('open-threads-all')), findsNothing);
      await tester.tap(find.byKey(const Key('open-thread-th-sofia')));
      await settle(tester);
      final screen = tester.widget<ThreadScreen>(find.byType(ThreadScreen));
      expect(screen.threadId, 'th-sofia');
      // El hilo carga y anima: se deja terminar antes de cerrar la prueba.
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('con más de tres, «Ver los N» abre la lista completa', (tester) async {
      final now = clock.now();
      final many = [
        ...sampleOpenThreads(now),
        for (var i = 0; i < 3; i++)
          OpenThread(
            id: 'th-x$i',
            title: 'Rutina para Cliente $i',
            clientName: 'Cliente $i',
            state: OpenThreadState.draftReady,
            version: 1,
            lastActivityAt: now.subtract(Duration(days: 3 + i)),
          ),
      ];
      await pumpApp(tester, proApi(), withServices: _with(many));
      await scrollTo(tester, find.byKey(const Key('open-threads-all')), const Key('pro-home'));
      expect(find.text('Ver los 6'), findsOneWidget);
      await tester.tap(find.byKey(const Key('open-threads-all')));
      await settle(tester);
      expect(find.byKey(const Key('open-threads-list')), findsOneWidget);
      await scrollTo(tester, find.byKey(const Key('open-thread-th-x2')), const Key('open-threads-list'));
      expect(find.textContaining('Borrador listo para revisar', findRichText: true), findsWidgets);
    });

    testWidgets('al volver de un hilo que se aprobó, deja de estar en la lista', (tester) async {
      final threads = sampleOpenThreads(clock.now());
      await pumpApp(tester, proApi(), withServices: _with(threads));
      router(tester).push('/pro/hilos');
      await settle(tester);
      expect(find.byKey(const Key('open-thread-th-sofia')), findsOneWidget);
      await tester.tap(find.byKey(const Key('open-thread-th-sofia')));
      await settle(tester);
      expect(find.byType(ThreadScreen), findsOneWidget);
      threads.removeWhere((t) => t.id == 'th-sofia'); // se aprobó en el hilo
      router(tester).pop();
      await settle(tester);
      expect(find.byKey(const Key('open-threads-list')), findsOneWidget);
      expect(find.byKey(const Key('open-thread-th-sofia')), findsNothing);
      expect(find.byKey(const Key('open-thread-th-milagros')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('descartar un hilo: pregunta antes y deja de estar en la lista y en Inicio', (tester) async {
      await pumpApp(tester, proApi());
      router(tester).push('/pro/hilos');
      await settle(tester);
      await tester.tap(find.byKey(const Key('open-thread-discard-th-sofia')));
      await settle(tester);
      expect(find.text('¿Descartar «Rutina para Sofía»?'), findsOneWidget);
      expect(find.textContaining('El borrador no llega a nadie'), findsOneWidget);
      await tester.tap(find.text('Cancelar'));
      await settle(tester);
      expect(find.byKey(const Key('open-thread-th-sofia')), findsOneWidget);

      await tester.tap(find.byKey(const Key('open-thread-discard-th-sofia')));
      await settle(tester);
      await tester.tap(find.text('Descartar').last);
      await settle(tester, 40);
      expect(find.text('Descartaste «Rutina para Sofía».'), findsOneWidget);
      expect(find.byKey(const Key('open-thread-th-sofia')), findsNothing);
      expect(find.byKey(const Key('open-thread-th-milagros')), findsOneWidget);
      router(tester).pop();
      await settle(tester, 40);
      await scrollTo(tester, find.byKey(const Key('open-threads')), const Key('pro-home'));
      expect(find.text('PARA RETOMAR · 2'), findsOneWidget);
      await tester.pump(const Duration(seconds: 6));
    });

    testWidgets('el que espera al cliente lo dice al descartar', (tester) async {
      await pumpApp(tester, proApi());
      router(tester).push('/pro/hilos');
      await settle(tester);
      await tester.tap(find.byKey(const Key('open-thread-discard-th-milagros')));
      await settle(tester);
      expect(find.textContaining('Deja de esperar la respuesta'), findsOneWidget);
      await tester.tap(find.text('Cancelar'));
      await settle(tester);
    });

    test('la API: descartar es DELETE /api/ai/threads/:id', () async {
      final api = FakeApi()..on('DELETE', '/api/ai/threads/t1', (_) => FakeResponse(204, null));
      await ApiProRepository(fakeServices(api).api).discardThread('t1');
      expect(api.calls('DELETE', '/api/ai/threads/t1'), hasLength(1));
    });

    testWidgets('sin nada abierto, Inicio no muestra la sección y la lista lo dice', (tester) async {
      await pumpApp(tester, proApi(), withServices: _with(const []));
      expect(find.byKey(const Key('open-threads')), findsNothing);
      router(tester).push('/pro/hilos');
      await settle(tester);
      expect(find.text('Nada a medias: todo lo que armaste está aprobado o descartado.'), findsOneWidget);
    });

    test('la API: abiertos y esperando al cliente juntos, del más reciente al más viejo', () async {
      final api = FakeApi()
        ..on('GET', '/api/ai/threads', (r) => switch (r.query['status']) {
          'open' => [
            {
              'id': 't1',
              'kind': 'routine',
              'title': 'Rutina para Sofía',
              'status': 'open',
              'client': {'id': 'c1', 'name': 'Sofía Rojas'},
              'draft': {'id': 'd1', 'kind': 'routine', 'currentVersion': 3, 'approvedVersion': null, 'base': null},
              'lastActivityAt': '2026-12-10T10:00:00Z',
            },
            {
              'id': 't-coach',
              'kind': 'coach',
              'title': 'Tu plan',
              'status': 'open',
              'client': {'id': 'c9', 'name': 'Directo'},
              'draft': null,
              'lastActivityAt': '2026-12-11T10:00:00Z',
            },
            {
              'id': 't-prop',
              'kind': 'adjust_routine',
              'title': 'Ajuste de la rutina de Lucía',
              'status': 'open',
              'proposalId': 'p1',
              'client': {'id': 'c4', 'name': 'Lucía Fernández'},
              'draft': {'id': 'd4', 'kind': 'routine', 'currentVersion': 1, 'approvedVersion': null, 'base': null},
              'lastActivityAt': '2026-12-11T09:00:00Z',
            },
            {
              'id': 't3',
              'kind': 'adjust_diet',
              'title': 'Ajuste de la dieta de Ana',
              'status': 'open',
              'client': {'id': 'c3', 'name': 'Ana Ruiz'},
              'draft': null,
              'lastActivityAt': '2026-12-08T10:00:00Z',
            },
          ],
          _ => [
            {
              'id': 't2',
              'kind': 'diet',
              'title': 'Dieta para Milagros',
              'status': 'waiting_client',
              'client': {'id': 'c2', 'name': 'Milagros Chávez'},
              'draft': null,
              'lastActivityAt': '2026-12-09T10:00:00Z',
            },
          ],
        });
      final repo = ApiProRepository(fakeServices(api).api);
      final list = await repo.openThreads();
      // Sin el hilo del entrenador IA ni el de una propuesta (ese va en «Por aprobar»).
      expect(list.map((t) => t.id), ['t1', 't2', 't3']);
      expect(list[0].stateLabel, 'Borrador listo · versión 3');
      expect(list[1].stateLabel, 'Esperando a Milagros');
      expect(list[1].diet, isTrue);
      expect(list[2].adjust && list[2].diet, isTrue);
      expect(list[2].stateLabel, 'Sin terminar');
      // Un ajuste sin tocar (v1 = el plan tal cual) y uno recién creado sin borrador.
      final adjust = OpenThread(id: 'x', title: '', clientName: 'Ana', state: OpenThreadState.draftReady, adjust: true, version: 1, lastActivityAt: DateTime(2026));
      expect(adjust.stateLabel, 'Sin cambios todavía');
      // Lo dice la API (`working`: una corrida en cola o andando), no el reloj.
      final queued = OpenThread.fromJson({
        'id': 'y',
        'kind': 'routine',
        'title': 'Rutina para Ana',
        'status': 'open',
        'client': {'id': 'ana', 'name': 'Ana Paredes'},
        'draft': null,
        'lastActivityAt': '2026-12-01T10:00:00Z',
        'working': true,
      });
      expect(queued.stateLabel, 'La IA lo está armando');
      final stale = OpenThread(id: 'z', title: '', clientName: 'Ana', state: OpenThreadState.unfinished, lastActivityAt: clock.now());
      expect(stale.stateLabel, 'Sin terminar');
      expect(api.requests.map((r) => r.query['status']).toSet(), {'open', 'waiting_client'});
    });
  });

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    testWidgets('para retomar sin desbordes y tocable para TalkBack ($name)', (tester) async {
      final sem = tester.ensureSemantics();
      await pumpApp(tester, proApi(), size: size, textScale: scale);
      await scrollTo(tester, find.byKey(const Key('open-thread-th-diego')), const Key('pro-home'));
      expectButtonsActionable(tester, 'inicio');
      router(tester).push('/pro/hilos');
      await settle(tester);
      expectButtonsActionable(tester, 'lista');
      sem.dispose();
    });
  }
}
