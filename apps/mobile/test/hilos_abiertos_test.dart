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
  Future<List<OpenThread>> openThreads() async => threads;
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
      expect(list.map((t) => t.id), ['t1', 't2', 't3']);
      expect(list[0].stateLabel, 'Borrador listo · versión 3');
      expect(list[1].stateLabel, 'Esperando a Milagros');
      expect(list[1].diet, isTrue);
      expect(list[2].adjust && list[2].diet, isTrue);
      expect(list[2].stateLabel, 'Sin terminar');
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
