import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/pro/insights.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/pausa.dart';
import 'support/phase4.dart';

/// Pausar a un cliente y reactivarlo (dueño o admin), con respuestas reales de la API local.
void main() {
  setUpAll(initFormats);

  final lucia = pausaLucia;
  Json fx(String name) => pausaFixture(name);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  /// Lucía (activa o en pausa) y Carlos, siempre activo; el PATCH cambia su estado como la API.
  Future<FakeApi> open(WidgetTester tester, {String role = 'owner', bool paused = false, bool list = false}) async {
    final api = proApi(role: role);
    withPausa(api, paused: paused);
    await pumpApp(
      tester,
      api,
      withServices: withPausaServices,
      size: const Size(412, 915),
    );
    if (list) {
      router(tester).go('/pro/clientes');
    } else {
      router(tester).push('/pro/cliente/$lucia?nombre=Lucía Fernández');
    }
    await settle(tester);
    return api;
  }

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tapIn(tester, f);
    await settle(tester, 40);
  }

  void testPause(String name, Future<void> Function(WidgetTester tester) body) => testWidgets(name, (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 12, 10)), () async {
      await body(tester);
      await tester.pump(const Duration(seconds: 5));
    });
  });

  testPause('el dueño pausa a un cliente: pregunta antes, con lo del cobro en palabras', (tester) async {
    final api = await open(tester);
    await reveal(tester, find.byKey(const Key('client-pause')));
    expect(find.text('Pausar a Lucía'), findsOneWidget);
    await tap(tester, find.byKey(const Key('client-pause')));
    expect(find.text('¿Pausar a Lucía?'), findsOneWidget);
    expect(find.textContaining('Si la pausa es antes del 1 de enero, no se cobra en enero.'), findsOneWidget);
    expect(api.calls('PATCH', '/api/clients/$lucia'), isEmpty);
    await tap(tester, find.text('Pausar').last);
    expect(api.calls('PATCH', '/api/clients/$lucia').single.json, {'status': 'inactive'});
    expect(find.text('Listo: Lucía quedó en pausa.'), findsOneWidget);
    await settle(tester, 40);
    await reveal(tester, find.byKey(const Key('client-paused')));
    expect(find.byKey(const Key('client-paused')), findsOneWidget);
    expect(find.text('Ve su historial, pero no registra entrenos ni comidas.'), findsOneWidget);
    await reveal(tester, find.byKey(const Key('client-resume')));
    expect(find.text('Reactivar a Lucía'), findsOneWidget);
  });

  testPause('si cancela, no cambia nada', (tester) async {
    final api = await open(tester);
    await tap(tester, find.byKey(const Key('client-pause')));
    await tap(tester, find.text('Cancelar'));
    expect(api.calls('PATCH', '/api/clients/$lucia'), isEmpty);
    expect(find.byKey(const Key('client-paused')), findsNothing);
  });

  testPause('el dueño reactiva a un cliente en pausa', (tester) async {
    final api = await open(tester, paused: true);
    expect(find.byKey(const Key('client-paused')), findsOneWidget);
    await tap(tester, find.byKey(const Key('client-resume')));
    expect(find.text('¿Reactivar a Lucía?'), findsOneWidget);
    await tap(tester, find.text('Reactivar').last);
    expect(api.calls('PATCH', '/api/clients/$lucia').single.json, {'status': 'active'});
    expect(find.text('Listo: Lucía puede volver a registrar.'), findsOneWidget);
    await settle(tester, 40);
    expect(find.byKey(const Key('client-paused')), findsNothing);
    await reveal(tester, find.byKey(const Key('client-pause')));
    expect(find.byKey(const Key('client-pause')), findsOneWidget);
  });

  testPause('el entrenador no ve la opción (la API se lo niega igual)', (tester) async {
    await open(tester, role: 'trainer');
    await reveal(tester, find.byKey(const Key('client-chat')));
    await tester.drag(find.byKey(const Key('client-progress')), const Offset(0, -4000));
    await settle(tester);
    expect(find.byKey(const Key('client-access')), findsNothing);
  });

  testPause('en Clientes, los pausados van aparte y no cuentan como activos', (tester) async {
    await open(tester, paused: true, list: true);
    expect(find.text('1 activo · 1 en pausa'), findsOneWidget);
    await reveal(tester, find.byKey(const Key('clients-paused')));
    expect(find.text('Ve su historial, no registra'), findsOneWidget);
    expect(find.text('Carlos Huamán'), findsOneWidget);
  });

  test('las respuestas reales se leen', () {
    expect(ClientSheet.fromJson(fx('pausada')).paused, isTrue);
    expect(ClientSheet.fromJson(fx('reactivada')).paused, isFalse);
    expect(fx('lista-pausada')['status'], 'inactive');
    expect(fx('cliente-me')['clientStatus'], 'inactive');
    expect((fx('entrenador-403')['body'] as Map)['error']['message'], 'Solo el dueño o un administrador cambia el estado o la asignación.');
  });
}
