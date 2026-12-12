// Editar a mano el plan que Sofía ya tiene, con el repositorio de producción (`ApiAiRepository`) contra respuestas
// reales: las de `test/fixtures/api/pro/edicion/` se grabaron en cadena de la API local (semilla demo, IA simulada,
// 12 dic 2026) como Karla en Gym Titan. El ajuste empieza en la versión 1 (su rutina de hoy); quitar da la 2, deshacer
// la 3, agregar el remo la 4, mover la sentadilla al final la 5, agregar el Día D la 6 y renombrar el Día B y pasarlo
// al jueves la 7, que se aprueba.

import 'dart:convert';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/pro/api_ai.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/ui/hilo/hilo.dart' show DragHandle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/pro_api.dart';

Object? ed(String name) => jsonDecode(File('test/fixtures/api/pro/edicion/$name.json').readAsStringSync());
final ids = (ed('ids')! as Map).cast<String, String>();
final thread = ids['threadId']!, draft = ids['draftId']!, row0 = ids['row0']!, dayA = ids['dayA']!, dayB = ids['dayB']!;
final client = ids['clientId']!;

/// La versión que devuelve cada paso de la cadena, para que el hilo se lea como quedó.
Map<String, dynamic> withVersion(String step) {
  final t = (ed('thread')! as Map).cast<String, dynamic>();
  return {...t, 'version': ed(step)};
}

FakeApi editApi() {
  final api = realProApi();
  var last = 'thread';
  Object? step(String name, [int status = 200]) {
    last = name;
    return FakeResponse(status, ed(name));
  }

  api
    ..on('GET', '/api/ai/threads/$thread', (_) => last == 'thread' ? ed('thread') : withVersion(last))
    ..on('GET', '/api/ai/threads/$thread/stream', (_) => FakeRaw('event: ready\ndata: {"threadId":"$thread","activeRunId":null}\n\n'))
    ..on('GET', '/api/ai/drafts/$draft/catalog', (r) => ed((r.query['q'] as String? ?? '').isEmpty ? 'catalog-empty' : 'catalog-remo'))
    ..on('DELETE', '/api/ai/drafts/$draft/rows/$row0', (_) => step('remove'))
    ..on('POST', '/api/ai/drafts/$draft/undo', (_) => step('undo'))
    ..on('POST', '/api/ai/drafts/$draft/rows', (_) => step('add', 201))
    ..on('POST', '/api/ai/drafts/$draft/rows/$row0/move', (_) => step('move'))
    ..on('POST', '/api/ai/drafts/$draft/days', (_) => step('day-add', 201))
    ..on('PATCH', '/api/ai/drafts/$draft/days/$dayB', (_) => step('day-edit'))
    ..on('POST', '/api/ai/threads/$thread/client-note', (_) => ed('note'))
    ..on('POST', '/api/ai/threads/$thread/approve', (_) => ed('approve'))
    ..on('GET', '/api/ai/threads', (r) => ed(api.calls('POST', '/api/ai/threads').isEmpty ? 'open-none' : 'open-one'))
    ..on('POST', '/api/ai/threads', (_) => FakeResponse(201, ed('create')));
  return api;
}

void main() {
  setUpAll(initFormats);
  final today = DateTime(2026, 12, 12, 13, 50);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  Future<void> open(WidgetTester tester, Finder f) async {
    await tapIn(tester, f);
    await settle(tester, 30);
  }

  String name(Map<String, dynamic> version, String key, int i) {
    final days = (version['content'] as Map)['days'] as List;
    final d = days.cast<Map<String, dynamic>>().firstWhere((x) => x['key'] == key);
    return ((d['rows'] as List)[i] as Map)['exercise']['name'] as String;
  }

  group('Editar el plan asignado, sin el chat (respuestas reales)', () {
    test('«Editar» abre un ajuste nuevo si no hay uno abierto, y si lo hay lo retoma', () async {
      final api = editApi();
      final repo = ApiAiRepository(ApiClient(baseUrl: 'http://api.test', adapter: api));
      expect(await repo.editPlan(client, DraftKind.routine), thread);
      final post = api.calls('POST', '/api/ai/threads').single;
      expect(post.json, {'kind': 'adjust_routine', 'clientId': client, 'start': false}, reason: 'sin pedido: sin la IA');
      expect(api.calls('GET', '/api/ai/threads').first.query, containsPair('kind', 'adjust_routine'));
      // Ya abierto: no crea otro.
      expect(await repo.editPlan(client, DraftKind.routine), thread);
      expect(api.calls('POST', '/api/ai/threads'), hasLength(1));
    });

    testWidgets('quitar y deshacer, agregar del catálogo, arrastrar, día nuevo, renombrar y aprobar', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final api = editApi();
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        router(tester).push('/pro/hilo?id=$thread&editar=1');
        await settle(tester, 30);
        final v1 = (ed('thread')! as Map)['version'] as Map<String, dynamic>;
        final squat = name(v1, dayA, 0);

        // Abre en la mesa de trabajo: el plan entero, sin nada que aprobar todavía.
        expect(find.text('Ajuste para Sofía'), findsWidgets);
        expect(find.text('Listo'), findsOneWidget, reason: 'en edición');
        expect(find.byKey(const Key('edit-hint')), findsOneWidget);
        expect(find.byKey(const Key('to-assign')), findsNothing);
        await reveal(tester, find.byKey(Key('editable-$row0')));
        expect(find.byKey(Key('editable-$row0')), findsOneWidget, reason: 'la fila dice que se puede tocar');

        // 1) Deslizar para quitar la sentadilla: se va enseguida y ofrece deshacer.
        await reveal(tester, find.byKey(Key('row-$row0')));
        await tester.drag(find.byKey(Key('row-$row0')), const Offset(-600, 0));
        await settle(tester, 30);
        final del = api.calls('DELETE', '/api/ai/drafts/$draft/rows/$row0').single;
        expect(del.headers['If-Match'], '1');
        expect(find.byKey(const Key('undo-snack')), findsOneWidget);
        expect(find.text('Quitaste «$squat»'), findsOneWidget);
        expect(find.byKey(Key('row-$row0')), findsNothing);

        // 2) Deshacer desde el aviso.
        await open(tester, find.byKey(const Key('undo-snack-action')));
        expect(api.calls('POST', '/api/ai/drafts/$draft/undo').single.headers['If-Match'], '2');
        expect(find.byKey(const Key('undo-snack')), findsNothing);
        await reveal(tester, find.byKey(Key('row-$row0')));
        expect(find.byKey(Key('row-$row0')), findsOneWidget);

        // 3) Agregar al Día A buscando en el catálogo.
        await open(tester, find.byKey(Key('add-row-$dayA')));
        expect(find.byKey(const Key('catalog-picker')), findsOneWidget);
        final first = api.calls('GET', '/api/ai/drafts/$draft/catalog').first.query;
        expect(first['limit'], '30');
        expect(first['q'] ?? '', '', reason: 'sin escribir: lo primero del catálogo');
        await tester.enterText(find.byKey(const Key('catalog-search')), 'remo');
        await settle(tester, 20);
        expect(api.calls('GET', '/api/ai/drafts/$draft/catalog').last.query['q'], 'remo');
        final remo = ((ed('catalog-remo')! as List).first as Map)['name'] as String;
        await open(tester, find.byKey(Key('pick-$remo')));
        final add = api.calls('POST', '/api/ai/drafts/$draft/rows').single;
        expect(add.headers['If-Match'], '3');
        expect(add.json, {'where': {'dayKey': dayA}, 'exerciseId': ids['picked']});
        expect(find.byKey(const Key('catalog-picker')), findsNothing);
        await reveal(tester, find.text(remo));
        expect(find.text(remo), findsWidgets);

        // 4) Arrastrar la sentadilla al final del Día A (por el asa).
        final rowsA = ((((ed('add')! as Map)['content'] as Map)['days'] as List).cast<Map>().firstWhere((d) => d['key'] == dayA)['rows'] as List);
        final lastRow = (rowsA.last as Map)['rowId'] as String;
        await reveal(tester, find.byKey(Key('row-$row0')));
        await tester.ensureVisible(find.byKey(Key('row-$row0')));
        await settle(tester, 4);
        final handle = find.descendant(of: find.byKey(Key('row-$row0')), matching: find.byType(DragHandle));
        final from = tester.getCenter(handle);
        // Hasta el borde de abajo de la última (la distancia en el orden, se vea o no en pantallas chicas).
        final to = from + Offset(0, tester.getBottomLeft(find.byKey(Key('row-$lastRow'))).dy - tester.getCenter(find.byKey(Key('row-$row0'))).dy);
        final g = await tester.startGesture(from);
        await tester.pump(const Duration(milliseconds: 100));
        for (var i = 1; i <= 10; i++) {
          await g.moveTo(Offset(from.dx, from.dy + (to.dy - from.dy + 4) * i / 10));
          await tester.pump(const Duration(milliseconds: 30));
        }
        await g.up();
        await settle(tester, 30);
        final move = api.calls('POST', '/api/ai/drafts/$draft/rows/$row0/move').single;
        expect(move.headers['If-Match'], '4');
        expect(move.json, {'index': rowsA.length - 1}, reason: 'el lugar final dentro de su día');
        await reveal(tester, find.byKey(Key('changed-$row0')));
        expect(find.descendant(of: find.byKey(Key('row-$row0')), matching: find.text('MOVIDO')), findsOneWidget);

        // 5) Agregar un día.
        await open(tester, find.byKey(const Key('add-section')));
        final day = api.calls('POST', '/api/ai/drafts/$draft/days').single;
        expect(day.headers['If-Match'], '5');
        expect(day.json, isEmpty, reason: 'nombre y día de la semana los pone la API');
        await reveal(tester, find.text('DÍA D'));
        expect(find.text('DÍA D'), findsOneWidget);
        expect(find.text('Agregaste el Día D'), findsOneWidget, reason: 'el aviso nombra el día nuevo');
        expect(find.text('Sin ejercicios todavía.'), findsOneWidget);

        // 6) Renombrar el Día B y pasarlo al jueves.
        await open(tester, find.byKey(Key('section-edit-$dayB')));
        expect(find.byKey(const Key('section-sheet')), findsOneWidget);
        await tester.enterText(find.byKey(const Key('section-name')), 'Espalda y brazos');
        await tester.tap(find.byKey(const Key('weekday-4')));
        await tester.pump();
        await open(tester, find.byKey(const Key('section-save')));
        final patch = api.calls('PATCH', '/api/ai/drafts/$draft/days/$dayB').single;
        expect(patch.headers['If-Match'], '6');
        expect(patch.json, {'name': 'Espalda y brazos', 'weekday': 4});
        await reveal(tester, find.text('ESPALDA Y BRAZOS · JUEVES'));
        expect(find.text('ESPALDA Y BRAZOS · JUEVES'), findsOneWidget);
        expect(find.text('DÍA B'), findsNothing);

        // 7) Listo: ya hay algo que aprobar; el aviso al cliente cuenta lo que cambió.
        await open(tester, find.byKey(const Key('draft-edit')));
        expect(find.byKey(const Key('edit-hint')), findsNothing);
        await open(tester, find.byKey(const Key('to-assign')));
        expect(find.text('Aprobar ajuste para Sofía'), findsOneWidget);
        await settle(tester, 30);
        final note = (ed('note')! as Map)['text'] as String;
        expect(note, contains('agregué el Día D'));
        await reveal(tester, find.byKey(const Key('assign-note')));
        expect(tester.widget<TextField>(find.byKey(const Key('assign-note'))).controller!.text, note);
        await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(500, 0));
        await settle(tester, 40);
        final approve = api.calls('POST', '/api/ai/threads/$thread/approve').single;
        expect(approve.json['version'], 7);
        expect(approve.json['clientNote'], note);
        expect(approve.json['notifyClient'], isTrue);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 7));
      });
    });
  });
}
