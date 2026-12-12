import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/pro/api_ai.dart';
import 'package:easygym/pro/ai_thread.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/fx/kit.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Guarda lo que se pidió crear.
class _Rec extends FakeAiRepository {
  final created = <ParsedRequest>[];
  final batches = <(DraftKind, List<String>, String)>[];
  /// Para probar lo que no sale bien (o nombres repetidos): responde esto en vez del falso.
  Future<List<AiThreadInfo>> Function(List<AiThreadInfo> made)? batchThen;
  Exception? Function(int call)? batchFails;
  ParsedRequest? Function(String text)? parseAs;

  @override
  Future<ParsedRequest?> parse(String text) async => parseAs != null ? parseAs!(text) : await super.parse(text);

  @override
  Future<List<AiThreadInfo>> createBatch(DraftKind kind, List<String> clientIds, String request) async {
    batches.add((kind, clientIds, request));
    final fail = batchFails?.call(batches.length);
    if (fail != null) throw fail;
    final made = await super.createBatch(kind, clientIds, request);
    return batchThen == null ? made : batchThen!(made);
  }

  @override
  Future<AiSnapshot> create(ParsedRequest request) {
    created.add(request);
    return super.create(request);
  }
}

/// Crear con IA completo: ajustar el plan que ya tiene (sin plan, se ofrece uno nuevo) y partir de
/// una plantilla de la biblioteca eligiendo para quién.
void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  Future<void> ask(WidgetTester tester, String text) async {
    await pumpApp(tester, proApi());
    router(tester).push('/pro/hilo', extra: text);
    await settle(tester);
  }

  group('Ajustar el plan que ya tiene', () {
    testWidgets('«Ajusta la rutina de Sofía» abre un ajuste de su rutina (ya no «llega pronto»)', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        await ask(tester, 'Ajusta la rutina de Sofía: menos piernas');
        expect(find.textContaining('llega pronto'), findsNothing);
        expect(find.text('Ajuste para Sofía'), findsOneWidget);
        // Parte de la rutina que tiene, ya como borrador (sin preguntas de una rutina nueva).
        expect(find.byKey(const Key('draft')), findsOneWidget);
        // Igual al plan de hoy no hay nada que aprobar (al cliente le llegaría «tiene cambios» sin cambios): primero
        // se cambia algo, tocando o pidiéndolo.
        expect(find.byKey(const Key('to-assign')), findsNothing);
        expect(find.byKey(const Key('adjust-hint')), findsOneWidget);
        expect(find.byKey(const Key('draft-edit')), findsOneWidget, reason: 'se puede editar a mano');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('sin plan que ajustar, ofrece armar uno nuevo con el mismo pedido', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        await ask(tester, 'Ajusta la dieta de Milagros');
        expect(find.text('Milagros no tiene una dieta por alimentos que ajustar. ¿Le armo una nueva con lo que pediste?'), findsOneWidget);
        await tester.tap(find.text('Armar una dieta nueva'));
        await settle(tester);
        expect(find.text('Dieta para Milagros'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });
  });

  group('Desde una plantilla', () {
    Future<_Rec> fromTemplate(WidgetTester tester) async {
      final rec = _Rec();
      await pumpApp(
        tester,
        proApi(),
        withServices: (b) => Services(
          api: b.api,
          secure: b.secure,
          local: b.local,
          push: b.push,
          pro: b.pro,
          ai: rec,
          dictation: b.dictation,
          insights: b.insights,
          catalog: b.catalog,
          billing: b.billing,
          coach: b.coach,
        ),
      );
      router(tester).push('/pro/hilo?plantilla=tpl-fullbody', extra: 'Arma una rutina a partir de mi plantilla «Full body».');
      await settle(tester);
      return rec;
    }

    testWidgets('sin cliente en el pedido: se elige de la lista (con buscador sin tildes) y la rutina parte de la plantilla', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = await fromTemplate(tester);
        expect(find.textContaining('Parto de tu plantilla'), findsOneWidget);
        await tester.tap(find.byKey(const Key('answer-Elegir cliente')));
        await settle(tester);
        expect(find.byKey(const Key('client-picker')), findsOneWidget);
        await tester.enterText(find.byKey(const Key('client-picker-search')), 'sofia');
        await tester.pump();
        expect(find.byKey(const Key('pick-carlos')), findsNothing);
        await tester.tap(find.byKey(const Key('pick-sofia')));
        await settle(tester);
        expect(find.byKey(const Key('client-picker')), findsNothing);
        expect(rec.created.single.templateId, 'tpl-fullbody');
        expect(rec.created.single.clientId, 'sofia');
        expect(rec.created.single.kind, DraftKind.routine);
        expect(find.text('Rutina para Sofía'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('cerrar el selector sin elegir deja volver a elegir; escribir el nombre también sirve', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = await fromTemplate(tester);
        await tester.tap(find.byKey(const Key('answer-Elegir cliente')));
        await settle(tester);
        Navigator.of(tester.element(find.byKey(const Key('client-picker')))).pop();
        await settle(tester);
        expect(find.byKey(const Key('answer-Elegir cliente')), findsOneWidget);
        expect(rec.created, isEmpty);
        await tester.enterText(find.byKey(const Key('composer')), 'Sofía');
        await tester.pump();
        await tester.tap(find.byKey(const Key('composer-action')));
        await settle(tester);
        expect(rec.created.single.templateId, 'tpl-fullbody');
        expect(rec.created.single.clientName, 'Sofía Rojas');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });
  });

  group('Varios clientes', () {
    Future<_Rec> open(WidgetTester tester, String text, [_Rec? given]) async {
      final rec = given ?? _Rec();
      await pumpApp(
        tester,
        proApi(),
        withServices: (b) => Services(
          api: b.api,
          secure: b.secure,
          local: b.local,
          push: b.push,
          pro: b.pro,
          ai: rec,
          dictation: b.dictation,
          insights: b.insights,
          catalog: b.catalog,
          billing: b.billing,
          coach: b.coach,
        ),
      );
      router(tester).push('/pro/hilo', extra: text);
      await settle(tester);
      return rec;
    }

    testWidgets('«Varios clientes»: se eligen dos o más y sale un hilo para cada uno, que se abre desde ahí', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = await open(tester, 'Rutina de fuerza para principiantes');
        await tester.tap(find.byKey(const Key('answer-Varios clientes')));
        await settle(tester);
        expect(find.text('¿Para quiénes?'), findsOneWidget);
        Future<void> pick(String q, String id) async {
          await tester.enterText(find.byKey(const Key('client-picker-search')), q);
          await tester.pump();
          await tester.tap(find.byKey(Key('pick-$id')));
          await tester.pump();
        }

        await pick('sofia', 'sofia');
        // Con uno solo todavía no.
        expect(tester.widget<BrandButton>(find.byKey(const Key('client-picker-done'))).onTap, isNull);
        await pick('carlos', 'carlos');
        expect(find.text('Armar para 2'), findsOneWidget);
        await tester.tap(find.byKey(const Key('client-picker-done')));
        await settle(tester);
        final (kind, ids, request) = rec.batches.single;
        expect(kind, DraftKind.routine);
        expect(ids, ['sofia', 'carlos']);
        expect(request, 'Rutina de fuerza para principiantes');
        expect(find.text('Sofía y Carlos', skipOffstage: false), findsOneWidget);
        expect(find.textContaining('Estoy armando 2 rutinas, una para cada uno'), findsOneWidget);
        // Se puede abrir cada uno (las opciones no se gastan).
        await tester.tap(find.byKey(const Key('answer-Carlos')));
        await settle(tester);
        expect(find.text('Rutina para Carlos'), findsOneWidget);
        router(tester).pop();
        await settle(tester);
        await tester.tap(find.byKey(const Key('answer-Sofía')));
        await settle(tester);
        expect(find.text('Rutina para Sofía'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    Future<void> pickMany(WidgetTester tester, List<String> ids) async {
      await tester.tap(find.byKey(const Key('answer-Varios clientes')));
      await settle(tester);
      for (final id in ids) {
        await tester.enterText(find.byKey(const Key('client-picker-search')), id);
        await tester.pump();
        await tester.tap(find.byKey(Key('pick-$id')));
        await tester.pump();
      }
      await tester.tap(find.byKey(const Key('client-picker-done')));
      await settle(tester);
    }

    testWidgets('dos con el mismo nombre de pila: van con el nombre completo y cada uno abre el suyo', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = _Rec()
          ..batchThen = (made) async => [
            for (final (i, t) in made.indexed)
              AiThreadInfo(id: t.id, kind: t.kind, title: t.title, clientId: t.clientId, clientName: ['Ana Paredes', 'Ana Ruiz'][i]),
          ];
        await open(tester, 'Rutina de fuerza para principiantes', rec);
        await pickMany(tester, ['sofia', 'carlos']);
        expect(find.byKey(const Key('answer-Ana Paredes')), findsOneWidget);
        expect(find.byKey(const Key('answer-Ana Ruiz')), findsOneWidget);
        await tester.tap(find.byKey(const Key('answer-Ana Ruiz')));
        await settle(tester);
        // El segundo hilo es el de Carlos en el repositorio falso.
        expect(find.text('Rutina para Carlos'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('si a alguno no le toca (tiene nutricionista), lo dice y arma para los demás', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = _Rec()
          ..batchFails = (call) => call == 1
              ? const ApiException(
                  'forbidden',
                  'Las dietas son del equipo de nutrición.',
                  status: 403,
                  reason: 'NOT_YOURS',
                  details: {
                    'reason': 'NOT_YOURS',
                    'clients': [
                      {'id': 'sofia', 'name': 'Sofía Rojas'},
                    ],
                  },
                )
              : null;
        // Sin nombre no se entiende para quién; con el primero elegido, que es una dieta.
        rec.parseAs = (t) => t.contains('. Para ')
            ? ParsedRequest(clientId: 'sofia', clientName: 'Sofía Rojas', kind: DraftKind.diet, text: t)
            : null;
        await open(tester, 'Plan de comidas para bajar grasa', rec);
        await pickMany(tester, ['sofia', 'carlos', 'ana']);
        expect(find.textContaining('Sofía ya tiene nutricionista en tu equipo'), findsOneWidget);
        await tester.tap(find.byKey(const Key('answer-Armar para los otros 2')));
        await settle(tester);
        expect(rec.batches.last.$1, DraftKind.diet);
        expect(rec.batches.last.$2, ['carlos', 'ana']);
        expect(find.textContaining('Estoy armando 2 dietas'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('si no se arma ninguno (el tope del día), lo dice y deja volver a elegir', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = _Rec()
          ..batchFails = (call) => call == 1
              ? const ApiException('limit_reached', 'Llegaste al tope de generaciones de hoy.', status: 429)
              : null;
        await open(tester, 'Rutina de fuerza para principiantes', rec);
        await pickMany(tester, ['sofia', 'carlos']);
        expect(find.text('No armé ninguno.'), findsOneWidget);
        expect(find.text('Llegaste al tope de generaciones de hoy.'), findsOneWidget);
        // Otra vez la pregunta, con sus opciones vivas (la de antes queda contestada).
        await tester.tap(find.byKey(const Key('answer-Varios clientes')).last);
        await settle(tester);
        expect(find.text('¿Para quiénes?'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('el pedido nombra a dos: «Para los 2» arma uno para cada uno; parecidos a un nombre, no', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        const two = [ClientPick(id: 'sofia', name: 'Sofía Rojas'), ClientPick(id: 'carlos', name: 'Carlos Huamán')];
        final rec = _Rec()
          ..parseAs = (t) => ParsedRequest(
            clientId: 'sofia',
            clientName: 'Sofía Rojas',
            kind: DraftKind.routine,
            text: t,
            candidates: two,
            allNamed: t.contains('Carlos'),
          );
        await open(tester, 'Rutina de fuerza para Sofía y Carlos', rec);
        await tester.tap(find.byKey(const Key('answer-Para los 2')));
        await settle(tester);
        expect(rec.batches.single.$2, ['sofia', 'carlos']);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('parecidos a un solo nombre: elegir a uno, sin «Para los 2»', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = _Rec()
          ..parseAs = (t) => ParsedRequest(
            clientId: 'sofia',
            clientName: 'Sofía Rojas',
            kind: DraftKind.routine,
            text: t,
            candidates: const [ClientPick(id: 'sofia', name: 'Sofía Rojas'), ClientPick(id: 'carlos', name: 'Carlos Huamán')],
          );
        await open(tester, 'Rutina para Sofi', rec);
        expect(find.byKey(const Key('answer-Sofía Rojas')), findsOneWidget);
        expect(find.byKey(const Key('answer-Para los 2')), findsNothing);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('si no se entiende qué, pregunta «¿Qué les armo?»', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final rec = await open(tester, 'Algo para la semana');
        await tester.tap(find.byKey(const Key('answer-Varios clientes')));
        await settle(tester);
        for (final id in ['jorge', 'daniela']) {
          await tester.enterText(find.byKey(const Key('client-picker-search')), id);
          await tester.pump();
          await tester.tap(find.byKey(Key('pick-$id')));
          await tester.pump();
        }
        await tester.tap(find.byKey(const Key('client-picker-done')));
        await settle(tester);
        // «Algo para la semana» no dice si es rutina o dieta.
        expect(find.text('¿Qué les armo?'), findsOneWidget);
        expect(rec.batches, isEmpty);
        await tester.tap(find.byKey(const Key('answer-Una dieta')));
        await settle(tester);
        expect(rec.batches.single.$1, DraftKind.diet);
        expect(rec.batches.single.$2, ['jorge', 'daniela']);
        expect(find.textContaining('Estoy armando 2 dietas'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });
  });

  group('Con la API', () {
    test('varios clientes: POST /api/ai/threads/batch con el pedido', () async {
      final api = FakeApi()
        ..on('POST', '/api/ai/threads/batch', (r) => [
          for (final id in (r.json['clientIds'] as List).cast<String>())
            {
              'id': 't-$id',
              'kind': r.json['kind'],
              'title': 'Rutina',
              'status': 'open',
              'client': {'id': id, 'name': id == 'a' ? 'Ana Ruiz' : 'Beto Díaz'},
              'draft': null,
              'lastActivityAt': '2026-12-10T10:00:00Z',
            },
        ]);
      final repo = ApiAiRepository(fakeServices(api).api);
      final out = await repo.createBatch(DraftKind.diet, ['a', 'b'], 'Bajar grasa');
      expect([for (final t in out) t.clientName], ['Ana Ruiz', 'Beto Díaz']);
      expect(api.requests.single.json, {'kind': 'diet', 'clientIds': ['a', 'b'], 'request': 'Bajar grasa'});
    });

    test('desde una plantilla manda fromTemplateId', () async {
      final api = FakeApi()
        ..on('POST', '/api/ai/threads', (r) => {
          'id': 't1',
          'kind': 'routine',
          'title': 'Rutina para Ana',
          'status': 'open',
          'client': {'id': 'u1', 'name': 'Ana Ruiz'},
          'draft': null,
          'lastActivityAt': '2026-12-10T10:00:00Z',
        })
        ..on('GET', '/api/ai/threads/t1', (_) => {
          'id': 't1',
          'kind': 'routine',
          'title': 'Rutina para Ana',
          'status': 'open',
          'client': {'id': 'u1', 'name': 'Ana Ruiz'},
          'draft': null,
          'messages': <Object>[],
          'version': null,
          'lastActivityAt': '2026-12-10T10:00:00Z',
        });
      final repo = ApiAiRepository(fakeServices(api).api);
      await repo.create(const ParsedRequest(clientId: 'u1', clientName: 'Ana Ruiz', kind: DraftKind.routine, text: 'x', templateId: 'tpl-1'));
      final sent = api.requests.firstWhere((r) => r.method == 'POST').json;
      expect((sent['kind'], sent['fromTemplateId'], sent['clientId']), ('routine', 'tpl-1', 'u1'));
    });

    test('el pedido de ajuste se entiende como ajuste y se crea como tal; sin plan llega NO_PLAN', () async {
      final api = FakeApi()
        ..on('POST', '/api/ai/requests/parse', (r) => {
          'clients': [
            {'id': 'u1', 'name': 'Ana Ruiz', 'image': null, 'confidence': 1},
          ],
          'template': false,
          'kind': 'adjust_diet',
          'kindConfidence': 0.9,
          'facts': <Object>[],
          'willUse': <Object>[],
        })
        ..on('POST', '/api/ai/threads', (r) => FakeResponse(400, {
          'error': {
            'code': 'invalid',
            'message': 'No tiene una dieta por alimentos que ajustar. Crea una nueva.',
            'details': {'reason': 'NO_PLAN'},
          },
        }));
      final repo = ApiAiRepository(fakeServices(api).api);
      final p = (await repo.parse('Ajusta la dieta de Ana'))!;
      expect((p.kind, p.adjust, p.apiKind), (DraftKind.diet, true, 'adjust_diet'));
      await expectLater(
        repo.create(p),
        throwsA(isA<ApiException>().having((e) => e.reason, 'reason', 'NO_PLAN')),
      );
      expect(api.requests.last.json['kind'], 'adjust_diet');
      expect(p.pick(adjust: false).apiKind, 'diet');
    });
  });

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    testWidgets('desde una plantilla, el selector sin desbordes y tocable para TalkBack ($name)', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final sem = tester.ensureSemantics();
        await pumpApp(tester, proApi(), size: size, textScale: scale);
        router(tester).push('/pro/hilo?plantilla=tpl-fullbody', extra: 'Arma una rutina a partir de mi plantilla «Full body».');
        await settle(tester);
        expectButtonsActionable(tester, 'pregunta');
        await tester.tap(find.byKey(const Key('answer-Elegir cliente')));
        await settle(tester);
        expectButtonsActionable(tester, 'selector');
        sem.dispose();
      });
    });
  }
}
