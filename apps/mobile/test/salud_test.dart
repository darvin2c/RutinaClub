import 'dart:convert';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/models/client_profile.dart';
import 'package:easygym/models/notification.dart';
import 'package:easygym/models/profile.dart';
import 'package:easygym/ui/fx/kit.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/ficha_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// «Actualizar mi salud»: el filtro de salud (PAR-Q) completo otra vez desde Mi ficha. Solo un «sí» nuevo cambia
/// algo: al directo se le pide el visto bueno como en el alta; con profesional, a él le llega el aviso.
Map<String, dynamic> sf(String name) =>
    (jsonDecode(File('test/fixtures/api/salud/$name.json').readAsStringSync()) as Map).cast();

void main() {
  setUpAll(initFormats);

  void testSalud(String name, Future<void> Function(WidgetTester tester) body) => testWidgets(name, (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 12, 10)), () async {
      await body(tester);
      await tester.pump(const Duration(seconds: 5));
    });
  });

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tapIn(tester, f);
    await settle(tester, 40);
  }

  Future<FakeApi> openHealth(WidgetTester tester, FakeApi api, {String status = 'clear', List<String> flags = const []}) async {
    withSalud(api, withFicha(api), status: status, flags: flags);
    await pumpApp(tester, api);
    ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider).push('/perfil');
    await settle(tester);
    await tap(tester, find.byKey(const Key('go-ficha')));
    await reveal(tester, find.byKey(const Key('ficha-edit-health')));
    return api;
  }

  /// Responde las seis: «sí» a las de [yes], «no» a las demás.
  Future<void> answer(WidgetTester tester, Set<String> yes) async {
    for (final k in parqQuestions.keys) {
      await tap(tester, find.byKey(Key('ficha-opt-parq-$k-${yes.contains(k) ? 'si' : 'no'}')));
    }
  }

  Finder save() => find.byKey(const Key('ficha-sheet-save'));

  testSalud('el cliente rehace las seis; sin responderlas todas no se guarda, y su profesional se entera', (tester) async {
    final api = await openHealth(tester, clientApi());
    expect(find.text('Nada que revisar'), findsOneWidget);
    await tap(tester, find.byKey(const Key('ficha-edit-health')));
    expect(find.text('Actualizar mi salud'), findsWidgets);
    // Nada marcado de antemano, y con una sin responder el botón sigue apagado.
    expect(tester.widget<BrandButton>(save()).onTap, isNull);
    for (final k in parqQuestions.keys.take(5)) {
      await tap(tester, find.byKey(Key('ficha-opt-parq-$k-${k == 'dizziness' ? 'si' : 'no'}')));
    }
    expect(tester.widget<BrandButton>(save()).onTap, isNull);
    await tap(tester, find.byKey(const Key('ficha-opt-parq-pregnancy-no')));
    await tap(tester, save());
    expect(api.calls('PUT', '/api/me/parq').single.json, {
      'heart': false,
      'chestPain': false,
      'dizziness': true,
      'bloodPressure': false,
      'joints': false,
      'pregnancy': false,
    });
    expect(find.text('Guardado. Tu profesional ya lo sabe y revisará tu plan.'), findsOneWidget);
    await reveal(tester, find.byKey(const Key('ficha-edit-health')));
    expect(find.text('Marcaste: mareos o desmayos · falta el visto bueno'), findsOneWidget);
  });

  testSalud('el directo responde lo mismo de antes: no cambia nada ni se le pide otra vez', (tester) async {
    final api = await openHealth(tester, directApi(), status: 'self_attested', flags: ['bloodPressure']);
    expect(find.text('Marcaste: presión alta · con visto bueno'), findsOneWidget);
    await tap(tester, find.byKey(const Key('ficha-edit-health')));
    await answer(tester, {'bloodPressure'});
    await tap(tester, save());
    expect(find.text('Guardado.'), findsOneWidget);
    expect(find.text('Antes de entrenar solo, consulta a un médico.'), findsNothing);
    expect(api.calls('POST', '/api/me/clearance/attest'), isEmpty);
    await reveal(tester, find.byKey(const Key('ficha-edit-health')));
    expect(find.text('Marcaste: presión alta · con visto bueno'), findsOneWidget);
  });

  testSalud('el directo marca algo nuevo: se le pide el visto bueno como en el alta y lo declara', (tester) async {
    final api = await openHealth(tester, directApi(), status: 'self_attested', flags: ['bloodPressure']);
    await tap(tester, find.byKey(const Key('ficha-edit-health')));
    await answer(tester, {'bloodPressure', 'joints'});
    await tap(tester, save());
    expect(find.text('Antes de entrenar solo, consulta a un médico.'), findsOneWidget);
    expect(find.textContaining('Ahora marcaste un problema de huesos o articulaciones.'), findsOneWidget);
    await tap(tester, find.text('Ya tengo su visto bueno'));
    expect(api.calls('POST', '/api/me/clearance/attest'), hasLength(1));
    expect(find.text('Listo. La IA cuida eso en tu plan.'), findsOneWidget);
    await reveal(tester, find.byKey(const Key('ficha-edit-health')));
    expect(find.text('Marcaste: presión alta y un problema de huesos o articulaciones · con visto bueno'), findsOneWidget);
  });

  testSalud('si lo consulta primero, queda pendiente el visto bueno', (tester) async {
    final api = await openHealth(tester, directApi());
    await tap(tester, find.byKey(const Key('ficha-edit-health')));
    await answer(tester, {'chestPain'});
    await tap(tester, save());
    await tap(tester, find.text('Lo consulto y vuelvo'));
    expect(api.calls('POST', '/api/me/clearance/attest'), isEmpty);
    await reveal(tester, find.byKey(const Key('ficha-edit-health')));
    expect(find.text('Marcaste: dolor en el pecho al moverse · falta el visto bueno'), findsOneWidget);
  });

  testSalud('su profesional lo ve en su ficha, sin poder cambiarlo', (tester) async {
    final api = proApi(role: 'trainer');
    final profile = withFicha(api, base: '/api/clients/lucia', injuriesBase: '/api/clients/lucia/injuries');
    profile['parq'] = sf('pro-perfil')['parq'];
    api.on('GET', '/api/clients/lucia', (_) => {'notes': null});
    await pumpApp(tester, api, withServices: demo4, size: const Size(412, 915));
    ProviderScope.containerOf(tester.element(find.byType(EasyGymApp)))
        .read(routerProvider)
        .push('/pro/cliente/lucia?nombre=Lucía Fernández');
    await settle(tester);
    await reveal(tester, find.byKey(const Key('client-ficha-health')));
    expect(find.textContaining('Marcó mareos o desmayos', findRichText: true), findsOneWidget);
    await tap(tester, find.byKey(const Key('client-ficha-open')));
    await reveal(tester, find.byKey(const Key('ficha-edit-health')));
    expect(find.text('Filtro de salud'), findsOneWidget);
    expect(find.text('Marcó: mareos o desmayos · falta el visto bueno'), findsOneWidget);
    await tap(tester, find.byKey(const Key('ficha-edit-health')));
    expect(find.text('Marcó mareos o desmayos'), findsOneWidget);
    expect(find.byKey(const Key('ficha-opt-parq-heart-si')), findsNothing);
    await tap(tester, find.byKey(const Key('ficha-health-ok')));
    expect(api.calls('PUT', '/api/me/parq'), isEmpty);
  });

  test('las respuestas reales se leen, y el aviso abre la ficha del cliente', () {
    expect(Clearance.fromJson(sf('directo-igual')).status, 'self_attested');
    final added = Clearance.fromJson(sf('directo-nueva'));
    expect(added.needsClearance, isTrue);
    expect(added.flags, ['bloodPressure', 'joints']);
    expect(Clearance.fromJson(sf('directo-visto-bueno')).status, 'self_attested');
    expect(ClientProfile.fromJson(sf('pro-perfil')).parq?.flags, ['dizziness']);
    expect(ClientProfile.fromJson(sf('directo-perfil')).parq?.status, 'self_attested');
    final aviso = sf('pro-aviso');
    expect(aviso['title'], 'Lucía actualizó su salud');
    final data = (aviso['data'] as Map).map((k, v) => MapEntry(k as String, '$v'));
    expect(routeForNotification('risk_flag', data: data), '/pro/cliente/${data['clientId']}');
    expect(parqList(['bloodPressure', 'joints', 'dizziness']), 'presión alta, un problema de huesos o articulaciones y mareos o desmayos');
  });
}
