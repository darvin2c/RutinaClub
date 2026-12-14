import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/models/diet.dart';
import 'package:easygym/pro/ai_thread.dart';
import 'package:easygym/pro/api_ai.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/library.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Guarda lo que se pidió crear.
class _Rec extends FakeAiRepository {
  _Rec() : super(pace: Duration.zero);
  final created = <ParsedRequest>[];
  ParsedRequest? Function(String text)? parseAs;

  @override
  Future<ParsedRequest?> parse(String text) async => parseAs != null ? parseAs!(text) : await super.parse(text);

  @override
  Future<AiSnapshot> create(ParsedRequest request) {
    created.add(request);
    return super.create(request);
  }
}

/// Un espacio recién creado: sin plantillas de muestra, solo las que guarde la IA.
class _EmptyShelf extends FakeProRepository {
  @override
  Future<List<LibraryTemplate>> templates() async => List.of(shelf);
}

/// Plantilla con IA sin cliente (D12): el hilo la arma sin ficha y al aprobarla queda en Biblioteca →
/// Plantillas, sin asignarse a nadie.
void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  Future<_Rec> open(
    WidgetTester tester, {
    String? text,
    String path = '/pro/hilo',
    bool emptyShelf = false,
    Size? size,
    double? scale,
    String role = 'owner',
  }) async {
    final rec = _Rec();
    await pumpApp(
      tester,
      proApi(role: role),
      size: size,
      textScale: scale,
      withServices: (b) {
        final s = Services(
          api: b.api,
          secure: b.secure,
          local: b.local,
          push: b.push,
          pro: emptyShelf ? _EmptyShelf() : FakeProRepository(),
          ai: rec,
          dictation: b.dictation,
          insights: b.insights,
          catalog: b.catalog,
          billing: b.billing,
          coach: b.coach,
        );
        return s;
      },
    );
    if (text != null || path != '/pro/hilo') {
      router(tester).push(path, extra: text);
      await settle(tester);
    }
    return rec;
  }

  Future<void> done(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 5));
  }

  const noClient = Key('answer-Sin cliente: guardar como plantilla');

  testWidgets('sin cliente en el pedido: «Sin cliente» la arma, se guarda como plantilla y aparece en Biblioteca', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      final rec = await open(tester, text: 'Rutina de 3 días para principiantes');
      expect(find.byKey(const Key('answer-Elegir cliente')), findsOneWidget);
      expect(find.byKey(const Key('answer-Varios clientes')), findsOneWidget);
      await tapIn(tester, find.byKey(noClient));
      await settle(tester);
      // Sin cliente: se pide como plantilla de rutina, sin clientId.
      final req = rec.created.single;
      expect((req.template, req.kind, req.text), (true, DraftKind.routine, 'Rutina de 3 días para principiantes'));
      expect(find.text('Plantilla de rutina'), findsOneWidget);
      expect(find.text('Sin cliente · se guarda en tu biblioteca'), findsOneWidget);
      // Nadie «la ve»: no se dice que un cliente aún no lo ve.
      expect(find.textContaining('aún no'), findsNothing);
      expect(find.text('Guardar como plantilla'), findsOneWidget);
      expect(find.text('Listo para asignar'), findsNothing);

      // Se guarda aquí mismo, sin la pantalla de asignar.
      await tapIn(tester, find.byKey(const Key('to-assign')));
      await settle(tester);
      expect(find.byKey(const Key('template-saved')), findsOneWidget);
      expect(find.text('Guardada como plantilla'), findsOneWidget);
      expect(find.text('Guardada en tu biblioteca'), findsOneWidget);
      expect(find.byKey(const Key('to-assign')), findsNothing);
      expect(find.byKey(const Key('assigned')), findsNothing);

      await tapIn(tester, find.byKey(const Key('answer-Ver en Biblioteca')));
      await settle(tester);
      expect(router(tester).routerDelegate.currentConfiguration.uri.path, '/pro/biblioteca');
      // Abre en Plantillas, con la nueva primero.
      expect(find.text('Cuerpo completo 3 días'), findsOneWidget);
      expect(find.text('Full body 3 días'), findsOneWidget);
      await done(tester);
    });
  });

  testWidgets('«Usarla para un cliente» abre un hilo que parte de la plantilla guardada', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      await open(tester, text: 'Rutina de 3 días para principiantes');
      await tapIn(tester, find.byKey(noClient));
      await settle(tester);
      await tapIn(tester, find.byKey(const Key('to-assign')));
      await settle(tester);
      await tapIn(tester, find.byKey(const Key('answer-Usarla para un cliente')));
      await settle(tester);
      final opened = tester.widgetList<ThreadScreen>(find.byType(ThreadScreen, skipOffstage: false)).last;
      expect(opened.templateId, startsWith('tpl-ia-'));
      // Pregunta para quién, partiendo de la plantilla.
      expect(find.byKey(const Key('answer-Elegir cliente')), findsOneWidget);
      await done(tester);
    });
  });

  testWidgets('«Plantilla de rutina…» se entiende sin cliente: no pregunta para quién', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      final rec = await open(tester, text: 'Plantilla de rutina de 4 días para intermedios');
      expect(find.byKey(noClient), findsNothing);
      expect(find.byKey(const Key('answer-Elegir cliente')), findsNothing);
      expect(rec.created.single.template, isTrue);
      expect(find.text('Guardar como plantilla'), findsOneWidget);
      await done(tester);
    });
  });

  testWidgets('una dieta sin cliente es una plantilla: pregunta las kcal, la arma y queda en Biblioteca con sus alimentos', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      final rec = await open(tester);
      // Como la API: 0 clientes, pero se entendió que es una dieta.
      rec.parseAs = (t) => ParsedRequest(clientId: '', clientName: '', kind: DraftKind.diet, kindKnown: true, text: t);
      router(tester).push('/pro/hilo', extra: 'Dieta para bajar, vegetariana');
      await settle(tester);
      await tapIn(tester, find.byKey(noClient));
      await settle(tester);
      expect((rec.created.single.template, rec.created.single.kind), (true, DraftKind.diet));
      expect(find.text('Plantilla de dieta'), findsOneWidget);
      // Sin meta en el pedido: pregunta para unas cuántas kcal, sin «Le pregunto a…» (no hay a quién).
      expect(find.textContaining('¿Para cuántas kcal armo la plantilla, más o menos?'), findsOneWidget);
      expect(find.byKey(const Key('answer-1800 kcal')), findsOneWidget);
      expect(find.textContaining('Le pregunto a'), findsNothing);
      expect(find.textContaining('Una dieta necesita a alguien'), findsNothing);

      // Fuera de rango: lo dice y se puede volver a responder.
      await tester.enterText(find.byKey(const Key('composer')), '900');
      await tester.pump();
      await tapIn(tester, find.byKey(const Key('composer-action')));
      await settle(tester);
      expect(find.text('Elige una meta entre 1200 y 4000 kcal.'), findsOneWidget);
      await tapIn(tester, find.byKey(const Key('answer-1800 kcal')));
      await settle(tester);
      expect(find.text('Plantilla · 1800 kcal'), findsWidgets);
      expect(find.textContaining('Plantilla de referencia: 1800 kcal'), findsOneWidget);
      expect(find.text('Guardar como plantilla'), findsOneWidget);

      await tapIn(tester, find.byKey(const Key('to-assign')));
      await settle(tester);
      expect(find.byKey(const Key('template-saved')), findsOneWidget);
      await tapIn(tester, find.byKey(const Key('answer-Ver en Biblioteca')));
      await settle(tester);
      await tapIn(tester, find.text('Plantilla · 1800 kcal'));
      await settle(tester);
      // Con sus alimentos: se puede usar como base y llevarla a la meta de alguien.
      await scrollTo(tester, find.textContaining('Avena, hojuela cruda · 1/2\u00a0taza'), const Key('template-detail'));
      expect(find.textContaining('Avena, hojuela cruda · 1/2\u00a0taza'), findsOneWidget);
      await tapIn(tester, find.byKey(const Key('template-use')));
      await settle(tester);
      final opened = tester.widgetList<ThreadScreen>(find.byType(ThreadScreen, skipOffstage: false)).last;
      expect(opened.templateId, startsWith('tpl-ia-'));
      expect(opened.templateKind, DraftKind.diet);
      expect(find.text('Arma una dieta a partir de mi plantilla «Plantilla · 1800 kcal».', skipOffstage: false), findsWidgets);
      await done(tester);
    });
  });

  testWidgets('desde una plantilla de dieta: para quién, y se arma de su tipo y desde ella', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      final rec = await open(tester);
      router(tester).push('/pro/hilo?plantilla=tpl-ia-x&tipo=dieta', extra: 'Arma una dieta a partir de mi plantilla «Plantilla · 1800 kcal».');
      await settle(tester);
      expect(find.textContaining('¿Para quién es? Parto de tu plantilla'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('composer')), 'Milagros');
      await tester.pump();
      await tapIn(tester, find.byKey(const Key('composer-action')));
      await settle(tester);
      final req = rec.created.single;
      expect((req.kind, req.templateId, req.template, req.clientId), (DraftKind.diet, 'tpl-ia-x', false, 'milagros'));
      expect(find.textContaining('Partí de la plantilla'), findsOneWidget);
      expect(find.text('Listo para asignar'), findsOneWidget);
      await done(tester);
    });
  });

  testWidgets('el pedido con las kcal la arma sin preguntar', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      final rec = await open(tester, text: 'Plantilla de dieta de 2000 kcal');
      expect(rec.created.single.kind, DraftKind.diet);
      expect(find.textContaining('¿Para cuántas kcal'), findsNothing);
      expect(find.text('Plantilla · 2000 kcal'), findsWidgets);
      await done(tester);
    });
  });

  testWidgets('vacío de Plantillas: «Crear una con la IA» abre el hilo y lo que se escribe arma la plantilla', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      final rec = await open(tester, emptyShelf: true);
      router(tester).go('/pro/biblioteca?seccion=plantillas');
      await settle(tester);
      expect(find.textContaining('Aún no tienes plantillas'), findsOneWidget);
      await tapIn(tester, find.byKey(const Key('template-new')));
      await settle(tester);
      expect(find.text('Plantilla nueva'), findsOneWidget);
      // Puede armar de los dos tipos: primero cuál.
      expect(find.textContaining('¿De rutina o de dieta?'), findsOneWidget);
      await tapIn(tester, find.byKey(const Key('answer-De rutina')));
      await settle(tester);
      expect(find.textContaining('Una plantilla de rutina: queda en tu biblioteca'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('composer')), '3 días, principiantes, en gym');
      await tester.pump();
      await tapIn(tester, find.byKey(const Key('composer-action')));
      await settle(tester);
      expect(rec.created.single.template, isTrue);
      await tapIn(tester, find.byKey(const Key('to-assign')));
      await settle(tester);
      await tapIn(tester, find.byKey(const Key('answer-Ver en Biblioteca')));
      await settle(tester);
      // Ya no está vacío: se volvió a leer.
      expect(find.textContaining('Aún no tienes plantillas'), findsNothing);
      expect(find.text('Cuerpo completo 3 días'), findsOneWidget);
      await done(tester);
    });
  });

  testWidgets('el nutricionista, desde el vacío de Plantillas, va directo a una de dieta', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      final rec = await open(tester, emptyShelf: true, role: 'nutritionist');
      router(tester).push('/pro/hilo?nueva=plantilla');
      await settle(tester);
      expect(find.textContaining('¿De rutina o de dieta?'), findsNothing);
      expect(find.textContaining('Te armo una plantilla de dieta, sin cliente'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('composer')), 'Para 1800 kcal, mantener');
      await tester.pump();
      await tapIn(tester, find.byKey(const Key('composer-action')));
      await settle(tester);
      // Aunque el pedido no diga «dieta».
      expect((rec.created.single.template, rec.created.single.kind), (true, DraftKind.diet));
      expect(find.text('Plantilla · 1800 kcal'), findsWidgets);
      await done(tester);
    });
  });

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    testWidgets('las tres opciones y la tarjeta de guardada sin desbordes y tocables para TalkBack ($name)', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        final sem = tester.ensureSemantics();
        await open(tester, text: 'Rutina de 3 días para principiantes', size: size, scale: scale);
        expectButtonsActionable(tester, 'pregunta');
        await tapIn(tester, find.byKey(noClient));
        await settle(tester);
        await tapIn(tester, find.byKey(const Key('to-assign')));
        await settle(tester);
        expectButtonsActionable(tester, 'guardada');
        sem.dispose();
        await done(tester);
      });
    });
  }

  group('Con la API', () {
    test('sin clientes y con template: una plantilla; sin template: no se entendió para quién, con lo que pidió', () async {
      var template = true;
      final api = FakeApi()
        ..on('POST', '/api/ai/requests/parse', (r) => {
          'clients': <Object>[],
          'template': template,
          'kind': 'diet',
          'kindConfidence': 0.9,
          'facts': <Object>[],
          'willUse': <Object>[],
        });
      final repo = ApiAiRepository(fakeServices(api).api);
      final t = (await repo.parse('Plantilla de dieta'))!;
      expect((t.template, t.noClient, t.kind), (true, false, DraftKind.diet));
      template = false;
      final n = (await repo.parse('Dieta de 1800'))!;
      expect((n.template, n.noClient, n.kind, n.kindKnown), (false, true, DraftKind.diet, true));
    });

    test('crear una plantilla manda clientId null; el hilo sin cliente es plantilla y lo guardado trae su id', () async {
      final thread = {
        'id': 't1',
        'kind': 'routine',
        'title': 'Plantilla de rutina',
        'status': 'open',
        'client': null,
        'draft': null,
        'lastActivityAt': '2026-12-10T10:00:00Z',
      };
      final api = FakeApi()
        ..on('POST', '/api/ai/threads', (r) => thread)
        ..on('GET', '/api/ai/threads/t1', (_) => {...thread, 'messages': <Object>[], 'version': null});
      final repo = ApiAiRepository(fakeServices(api).api);
      final snap = await repo.create(const ParsedRequest(clientId: '', clientName: '', kind: DraftKind.routine, text: 'x', template: true));
      final sent = api.requests.firstWhere((r) => r.method == 'POST').json;
      expect(sent.containsKey('clientId'), isTrue);
      expect((sent['kind'], sent['clientId']), ('routine', null));
      expect(snap.thread.template, isTrue);
      final msg = AiMsg.fromJson({
        'id': 'm1',
        'author': {'kind': 'system'},
        'body': 'Guardado como plantilla.',
        'parts': [
          {
            'type': 'assigned',
            'plan': {'kind': 'routine', 'id': 'r9', 'version': 1, 'name': 'Cuerpo completo 3 días'},
            'startDate': '2026-12-10',
          },
        ],
      });
      expect(msg.part<AssignedPart>()?.planId, 'r9');
      // Una dieta desde una plantilla manda su tipo y la plantilla.
      await repo.create(
        const ParsedRequest(clientId: 'u1', clientName: 'Ana', kind: DraftKind.diet, text: 'x', templateId: 'd9'),
      );
      final fromTpl = api.requests.where((r) => r.method == 'POST').last.json;
      expect((fromTpl['kind'], fromTpl['clientId'], fromTpl['fromTemplateId']), ('diet', 'u1', 'd9'));
      // Un hilo con cliente o un ajuste no son plantilla.
      expect(AiThreadInfo.fromJson({...thread, 'client': {'id': 'u1', 'name': 'Ana'}}).template, isFalse);
    });
  });

  test('una dieta de la API trae sus alimentos por comida: con ellos se usa como base, y se guardan igual', () {
    final j = {
      'id': 'd1',
      'name': 'Plantilla · 1800 kcal',
      'kcalTarget': 1800,
      'proteinG': 113,
      'carbsG': 225,
      'fatG': 60,
      'energy': {'method': 'referencia', 'bmr': null, 'tdee': null, 'adjustmentPct': 0, 'label': 'Referencia'},
      'meals': [
        {
          'id': 'm1',
          'name': 'Desayuno',
          'time': '07:30',
          'order': 1,
          'items': [
            {
              'id': 'i1',
              'foodId': 'f1',
              'food': {'name': 'Pan francés', 'group': 'cereales'},
              'portion': {'label': '1 unidad', 'grams': 30, 'count': 2},
              'macros': {'kcal': 160, 'proteinG': 5, 'carbsG': 32, 'fatG': 1},
            },
          ],
        },
      ],
    };
    final d = Diet.fromJson(j);
    expect(d.byFood, isTrue);
    final row = dietItemFromJson(d.meals.single.items.single);
    expect((row.name, row.amount), ('Pan francés', '2 × 1 unidad'));
    expect(Diet.fromJson(d.toJson()).byFood, isTrue);
    // Una de intercambios (o solo con menú de ejemplo) no.
    expect(Diet.fromJson({...j, 'meals': [{'id': 'm1', 'name': 'Desayuno', 'exampleMenu': 'Avena'}]}).byFood, isFalse);
  });
}
