import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/pro/api_ai.dart';
import 'package:easygym/pro/ai_thread.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/state/services.dart';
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
        expect(find.byKey(const Key('to-assign')), findsOneWidget);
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

  group('Con la API', () {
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
