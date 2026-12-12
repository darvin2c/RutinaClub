import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/pro/api_ai.dart';
import 'package:easygym/pro/models.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Crear con IA completo: ajustar el plan que ya tiene (sin plan, se ofrece uno nuevo).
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

  group('Con la API', () {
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
}
