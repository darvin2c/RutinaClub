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

/// La segunda grabación: Sofía con una lesión de rodilla (una advertencia real al agregar a mano) y una plantilla de
/// dieta editada a mano (agregar, mover, quitar, comida nueva, su hora y quitarla).
final ids2 = (ed('ids2')! as Map).cast<String, String>();

/// La cadena de [steps] en orden, sobre el hilo [threadFixture]: cada llamada responde el paso que le toca, y el
/// hilo se lee con la última versión.
FakeApi chainApi(String threadId, String threadFixture, Map<String, List<String>> steps) {
  final api = realProApi();
  String? last;
  final thread = (ed(threadFixture)! as Map).cast<String, dynamic>();
  api
    ..on('GET', '/api/ai/threads/$threadId', (_) => last == null ? thread : {...thread, 'version': ed(last!)})
    ..on('GET', '/api/ai/threads/$threadId/stream', (_) => FakeRaw('event: ready\ndata: {"threadId":"$threadId","activeRunId":null}\n\n'));
  for (final MapEntry(key: route, value: names) in steps.entries) {
    final [method, path] = route.split(' ');
    var n = 0;
    api.on(method, path, (_) {
      final name = names[n.clamp(0, names.length - 1)];
      n++;
      if (name.contains('catalog')) return ed(name);
      last = name;
      return FakeResponse(method == 'POST' && !path.endsWith('/move') ? 201 : 200, ed(name));
    });
  }
  return api;
}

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

    testWidgets('agregar uno que carga la lesión: la advertencia real sale en el borrador y en la fila', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final d = ids2['warnDraft']!;
        final api = chainApi(ids2['warnThread']!, 'warn-thread', {
          'GET /api/ai/drafts/$d/catalog': ['warn-catalog'],
          'POST /api/ai/drafts/$d/rows': ['warn-add'],
        });
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        router(tester).push('/pro/hilo?id=${ids2['warnThread']}&editar=1');
        await settle(tester, 30);
        expect(find.byKey(const Key('draft-safety')), findsNothing);
        await open(tester, find.byKey(Key('add-row-${ids2['dayA']}')));
        await tester.enterText(find.byKey(const Key('catalog-search')), 'sentadilla');
        await settle(tester, 20);
        final risky = ids2['riskyName']!;
        // El motivo, antes de elegir: lo que no le conviene va al final y lo dice.
        expect(find.text('Carga la rodilla · es de nivel intermedio'), findsWidgets);
        await open(tester, find.byKey(Key('pick-$risky')));
        expect(api.calls('POST', '/api/ai/drafts/$d/rows').single.json, {
          'where': {'dayKey': ids2['dayA']},
          'exerciseId': ids2['risky'],
        });
        expect(find.text('Agregaste «$risky» al Día A · revisa la advertencia'), findsOneWidget);
        // Como cuando cambia la IA: la lista de advertencias y la marca en la fila.
        await reveal(tester, find.byKey(const Key('draft-safety')));
        expect(find.textContaining('$risky carga la rodilla'), findsOneWidget);
        expect(find.textContaining('nivel intermedio, más que el del cliente'), findsOneWidget);
        final added = (((ed('warn-add')! as Map)['changes'] as List).first as Map)['rowId'] as String;
        await reveal(tester, find.byKey(Key('row-$added')));
        expect(find.byKey(Key('warned-$added')), findsOneWidget);
        expect(find.descendant(of: find.byKey(Key('row-$added')), matching: find.text('NUEVO')), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 7));
      });
    });

    testWidgets('plantilla de dieta: agregar, mover y quitar un alimento; comida nueva, su hora y quitarla', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final d = ids2['dietDraft']!, meal0 = ids2['meal0']!, added = ids2['added']!, snack = ids2['snack']!;
        final api = chainApi(ids2['dietThread']!, 'diet-thread', {
          'GET /api/ai/drafts/$d/catalog': ['diet-catalog'],
          'POST /api/ai/drafts/$d/rows': ['diet-add'],
          'POST /api/ai/drafts/$d/rows/$added/move': ['diet-move'],
          'DELETE /api/ai/drafts/$d/rows/$added': ['diet-remove'],
          'POST /api/ai/drafts/$d/meals': ['diet-meal-add'],
          'PATCH /api/ai/drafts/$d/meals/$snack': ['diet-meal-edit'],
          'DELETE /api/ai/drafts/$d/meals/$snack': ['diet-meal-remove'],
        });
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        router(tester).push('/pro/hilo?id=${ids2['dietThread']}');
        await settle(tester, 30);
        // Una plantilla también tiene «Editar».
        expect(find.text('Borrador de plantilla'.toUpperCase()), findsOneWidget);
        await open(tester, find.byKey(const Key('draft-edit')));
        expect(find.byKey(const Key('edit-hint')), findsOneWidget);

        // Agregar del catálogo al desayuno.
        await open(tester, find.byKey(Key('add-row-$meal0')));
        expect(find.text('De las Tablas Peruanas, con su porción casera.'), findsOneWidget);
        await tester.enterText(find.byKey(const Key('catalog-search')), 'leche');
        await settle(tester, 20);
        final food = ids2['foodName']!;
        await open(tester, find.byKey(Key('pick-$food')));
        final add = api.calls('POST', '/api/ai/drafts/$d/rows').single;
        expect(add.headers['If-Match'], '1');
        expect(add.json, {'where': {'mealRowId': meal0}, 'foodId': ids2['food']});
        await reveal(tester, find.byKey(Key('row-$added')));
        expect(find.descendant(of: find.byKey(Key('row-$added')), matching: find.text(food)), findsOneWidget);

        // Subirlo al primer lugar arrastrando.
        final rows = ((((ed('diet-add')! as Map)['content'] as Map)['meals'] as List).first as Map)['items'] as List;
        final first = (rows.first as Map)['rowId'] as String;
        await tester.ensureVisible(find.byKey(Key('row-$added')));
        await settle(tester, 4);
        final from = tester.getCenter(find.descendant(of: find.byKey(Key('row-$added')), matching: find.byType(DragHandle)));
        final to = from + Offset(0, tester.getTopLeft(find.byKey(Key('row-$first'))).dy - tester.getCenter(find.byKey(Key('row-$added'))).dy);
        final g = await tester.startGesture(from);
        await tester.pump(const Duration(milliseconds: 100));
        for (var i = 1; i <= 10; i++) {
          await g.moveTo(Offset(from.dx, from.dy + (to.dy - from.dy) * i / 10));
          await tester.pump(const Duration(milliseconds: 30));
        }
        await g.up();
        await settle(tester, 30);
        final move = api.calls('POST', '/api/ai/drafts/$d/rows/$added/move').single;
        expect(move.headers['If-Match'], '2');
        expect(move.json, {'index': 0});

        // Quitarlo deslizando.
        await reveal(tester, find.byKey(Key('row-$added')));
        await tester.drag(find.byKey(Key('row-$added')), const Offset(-600, 0));
        await settle(tester, 30);
        expect(api.calls('DELETE', '/api/ai/drafts/$d/rows/$added').single.headers['If-Match'], '3');
        expect(find.text('Quitaste «$food»'), findsOneWidget);
        await tester.pump(const Duration(seconds: 7));

        // Una comida nueva: nombre y hora (propone el medio del hueco más largo: 7:30 → 13:00).
        await open(tester, find.byKey(const Key('add-section')));
        expect(find.text('10:00'), findsOneWidget);
        await tester.enterText(find.byKey(const Key('section-name')), 'Media mañana');
        await tester.pump();
        await open(tester, find.byKey(const Key('section-save')));
        final meal = api.calls('POST', '/api/ai/drafts/$d/meals').single;
        expect(meal.headers['If-Match'], '4');
        expect(meal.json, {'name': 'Media mañana', 'time': '10:00'});
        expect(find.text('Agregaste la media mañana'), findsOneWidget);
        await tester.pump(const Duration(seconds: 7));

        // Su hora, media hora más tarde, y quitarla.
        await open(tester, find.byKey(Key('section-edit-$snack')));
        await tapIn(tester, find.bySemanticsLabel('Más Hora'));
        await tapIn(tester, find.bySemanticsLabel('Más Hora'));
        await tester.pump();
        await open(tester, find.byKey(const Key('section-save')));
        final patch = api.calls('PATCH', '/api/ai/drafts/$d/meals/$snack').single;
        expect(patch.headers['If-Match'], '5');
        expect(patch.json, {'time': '10:30'});
        await reveal(tester, find.text('MEDIA MAÑANA · 10:30'));
        expect(find.text('MEDIA MAÑANA · 10:30'), findsOneWidget);
        await tester.pump(const Duration(seconds: 7));
        await open(tester, find.byKey(Key('section-edit-$snack')));
        await open(tester, find.byKey(const Key('section-remove')));
        expect(api.calls('DELETE', '/api/ai/drafts/$d/meals/$snack').single.headers['If-Match'], '6');
        expect(find.text('MEDIA MAÑANA · 10:30'), findsNothing);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 7));
      });
    });

    testWidgets('«Editar a mano» en una propuesta abre su hilo de ajuste en la mesa de trabajo', (tester) async {
      await withClock(Clock.fixed(today), () async {
        // POST …/edit responde el hilo de ajuste (la forma real: `{ thread }`); aquí, el ajuste grabado de Sofía.
        final api = editApi()..on('POST', '/api/ai/proposals/$luciaProposal/edit', (_) => {'thread': ed('thread')});
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        router(tester).push('/pro/propuesta/$luciaProposal');
        await settle(tester, 30);
        await reveal(tester, find.byKey(const Key('proposal-edit-hand')));
        await tester.tap(find.byKey(const Key('proposal-edit-hand')));
        await settle(tester, 30);
        expect(api.calls('POST', '/api/ai/proposals/$luciaProposal/edit'), hasLength(1));
        expect(router(tester).state.uri.queryParameters, {'id': thread, 'editar': '1'});
        // Abre editando, sin un mensaje a la IA.
        expect(find.text('Listo'), findsOneWidget, reason: 'en edición');
        expect(find.byKey(const Key('edit-hint')), findsOneWidget);
        expect(api.calls('POST', '/api/ai/threads/$thread/messages'), isEmpty);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 7));
      });
    });

    testWidgets('si el borrador cambió en otro lado, la fila deslizada vuelve y lo dice, sin ofrecer deshacer', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final api = editApi()
          // El 409 real de la API (VERSION_CHANGED), grabado al editar una versión vieja.
          ..on('DELETE', '/api/ai/drafts/$draft/rows/$row0', (_) => FakeResponse(409, proFixture('hilo-patch-stale')));
        await pumpApp(tester, api, withServices: withRealPro);
        await settle(tester, 30);
        router(tester).push('/pro/hilo?id=$thread&editar=1');
        await settle(tester, 30);
        await reveal(tester, find.byKey(Key('row-$row0')));
        final reads = api.calls('GET', '/api/ai/threads/$thread').length;
        await tester.drag(find.byKey(Key('row-$row0')), const Offset(-600, 0));
        await settle(tester, 30);
        expect(find.text('El borrador cambió: te muestro la versión nueva.'), findsOneWidget);
        expect(api.calls('GET', '/api/ai/threads/$thread').length, greaterThan(reads), reason: 'vuelve a leer el hilo');
        expect(find.byKey(const Key('undo-snack')), findsNothing);
        await reveal(tester, find.byKey(Key('row-$row0')));
        expect(find.byKey(Key('row-$row0')), findsOneWidget, reason: 'la fila vuelve');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 7));
      });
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
