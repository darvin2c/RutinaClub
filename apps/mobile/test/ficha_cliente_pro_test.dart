import 'dart:convert';
import 'dart:io';

import 'package:easygym/app.dart';
import 'package:easygym/models/client_profile.dart';
import 'package:easygym/ui/fx/kit.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/ficha_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// La ficha del cliente para su profesional: verla desde Clientes, corregirla a mano (también la lesión que el
/// cliente no puede dar por resuelta) y anotar algo que solo ve el equipo.
Object? fp(String name) => jsonDecode(File('test/fixtures/api/ficha-pro/$name.json').readAsStringSync());

void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  void testFicha(String name, Future<void> Function(WidgetTester tester) body) => testWidgets(name, (tester) async {
    await body(tester);
    await tester.pump(const Duration(seconds: 5));
  });

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tapIn(tester, f);
    await settle(tester, 40);
  }

  Future<void> see(WidgetTester tester, String text) async {
    await reveal(tester, find.text(text));
    expect(find.text(text), findsOneWidget);
  }

  /// Karla en la ficha de Lucía (`/pro/cliente/lucia`), con su ficha con estado.
  Future<FakeApi> openLucia(WidgetTester tester, {String? notes}) async {
    final api = proApi(role: 'trainer');
    withFicha(api, base: '/api/clients/lucia', injuriesBase: '/api/clients/lucia/injuries');
    var saved = notes;
    api
      ..on('GET', '/api/clients/lucia', (_) => {'notes': saved})
      ..on('PATCH', '/api/clients/lucia', (r) {
        saved = r.json['notes'] as String?;
        return {'notes': saved};
      });
    await pumpApp(tester, api, withServices: demo4, size: const Size(412, 915));
    router(tester).push('/pro/cliente/lucia?nombre=Lucía Fernández');
    await settle(tester);
    return api;
  }

  testFicha('en Clientes se ven sus molestias y se abre su ficha', (tester) async {
    await openLucia(tester);
    await reveal(tester, find.byKey(const Key('client-ficha')));
    expect(find.textContaining('Rodilla derecha', findRichText: true), findsOneWidget);
    expect(find.textContaining('Hombro izquierdo', findRichText: true), findsOneWidget);
    await tap(tester, find.byKey(const Key('client-ficha-open')));
    expect(find.text('Ficha de Lucía'), findsOneWidget);
    // En tercera persona; la experiencia, con las mismas palabras que en el alta.
    await see(tester, 'LO QUE BUSCA');
    await see(tester, 'Entreno a veces');
  });

  testFicha('el profesional da por resuelta la que confirmó y queda a su nombre', (tester) async {
    final api = await openLucia(tester);
    await tap(tester, find.byKey(const Key('client-ficha-open')));
    await tap(tester, find.byKey(const Key('ficha-injury-inj-rodilla')));
    expect(find.text('Solo tu profesional la da por resuelta.'), findsNothing);
    await tap(tester, find.byKey(const Key('ficha-injury-resolve')));
    expect(api.calls('PATCH', '/api/clients/lucia/injuries/inj-rodilla').last.json, {'status': 'resuelta', 'confirm': true});
    expect(find.text('Listo, quedó resuelta.'), findsOneWidget);
    expect(find.text('Rodilla derecha'), findsNothing);
  });

  testFicha('corrige un dato de su ficha', (tester) async {
    final api = await openLucia(tester);
    await tap(tester, find.byKey(const Key('client-ficha-open')));
    await tap(tester, find.byKey(const Key('ficha-edit-goal')));
    expect(find.text('¿Qué quiere lograr?'), findsOneWidget);
    await tap(tester, find.byKey(const Key('ficha-opt-goal-bajar_grasa')));
    await tester.enterText(find.byKey(const Key('ficha-input-target')), '61');
    await settle(tester);
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(api.calls('PATCH', '/api/clients/lucia/profile').last.json, {'goal': 'bajar_grasa', 'targetWeightKg': 61});
    await see(tester, 'Bajar grasa · meta 61 kg');
  });

  testFicha('notas del equipo: se agregan y se corrigen', (tester) async {
    final api = await openLucia(tester);
    await tap(tester, find.byKey(const Key('client-ficha-open')));
    await reveal(tester, find.byKey(const Key('client-notes-edit')));
    await see(tester, 'Sin notas. Lo que anotes aquí solo lo ve el equipo.');
    await tap(tester, find.byKey(const Key('client-notes-edit')));
    expect(tester.widget<BrandButton>(find.byKey(const Key('client-notes-save'))).onTap, isNull);
    await tester.enterText(find.byKey(const Key('client-notes-input')), 'Viaja la última semana de diciembre.');
    await settle(tester);
    await tap(tester, find.byKey(const Key('client-notes-save')));
    expect(api.calls('PATCH', '/api/clients/lucia').last.json, {'notes': 'Viaja la última semana de diciembre.'});
    await see(tester, 'Viaja la última semana de diciembre.');
    expect(find.text('Editar la nota'), findsOneWidget);
  });

  test('las respuestas reales del equipo se leen', () {
    final ids = (fp('ids')! as Map).cast<String, String>();
    final before = ClientProfile.fromJson((fp('inicial')! as Map).cast());
    expect(before.activeInjuries.map((i) => i.title), containsAll(['Rodilla derecha', 'Hombro izquierdo']));
    final goal = ClientProfile.fromJson((fp('objetivo')! as Map).cast());
    expect(goal.goal, 'bajar_grasa');
    expect(goal.targetWeightKg, 61);
    final added = ClientProfile.fromJson((fp('agregada')! as Map).cast());
    final cuello = added.injuries.firstWhere((i) => i.joint == 'cuello');
    expect(cuello.title, 'Cuello');
    expect(cuello.confirmedBy, 'Karla Mendoza');
    final resolved = ClientProfile.fromJson((fp('resuelta')! as Map).cast());
    expect(resolved.injuries.firstWhere((i) => i.id == ids['rodilla']).active, isFalse);
    expect((fp('notas')! as Map)['notes'], 'Prefiere entrenar temprano. Viaja la última semana de diciembre.');
  });
}
