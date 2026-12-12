// «Mi ficha» con el repositorio de producción (`MyFichaApi`) contra respuestas reales: las de
// `test/fixtures/api/ficha/` se grabaron en cadena de la API local (semilla demo, 12 dic 2026) como Lucía, después de
// que Karla le anotó la rodilla derecha (confirmada por ella). Agregar el hombro, darlo por resuelto, que vuelva,
// intentar resolver la rodilla (403), corregir su texto y 5 días por semana.

import 'dart:convert';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/models/client_profile.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

Object? fi(String name) => jsonDecode(File('test/fixtures/api/ficha/$name.json').readAsStringSync());
final ids = (fi('ids')! as Map).cast<String, String>();

void main() {
  setUpAll(initFormats);

  test('la ficha real se lee completa', () {
    final p = ClientProfile.fromJson((fi('agregada')! as Map).cast());
    expect(p.goal, isNull);
    expect(p.goalDetail, 'Bajar 5 kg y ganar fuerza');
    expect(p.heightCm, 162);
    expect(p.weightKg, isNull);
    expect(p.lastWeightKg, 66.5);
    expect(p.birthDate, '1995-04-12');
    expect([for (final i in p.activeInjuries) i.title], containsAll(['Rodilla derecha', 'Hombro izquierdo']));
    final rodilla = p.injuries.firstWhere((i) => i.id == ids['rodilla']);
    expect(rodilla.confirmedBy, 'Karla Mendoza');
    expect(rodilla.source, 'profesional');
  });

  testWidgets('de punta a punta con las respuestas de la API', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 12, 10)), () async {
      final api = clientApi();
      var profile = fi('inicial');
      final steps = {
        'POST /api/me/injuries': ['agregada'],
        'PATCH /api/me/injuries/${ids['hombro']}': ['resuelta', 'reabierta'],
        'PATCH /api/me/profile': ['dias'],
      };
      api.on('GET', '/api/me/profile', (_) => profile);
      for (final MapEntry(key: route, value: names) in steps.entries) {
        final [method, path] = route.split(' ');
        var n = 0;
        api.on(method, path, (_) {
          profile = fi(names[n++]);
          return FakeResponse(method == 'POST' ? 201 : 200, profile);
        });
      }
      api.on('PATCH', '/api/me/injuries/${ids['rodilla']}', (r) {
        if (r.json['status'] == 'resuelta') return FakeResponse(403, fi('confirmada-403'));
        profile = fi('texto');
        return profile;
      });

      Future<void> tap(Finder f) async {
        await tapIn(tester, f);
        await settle(tester, 40);
      }

      Future<void> type(String key, String text) async {
        await tester.enterText(find.byKey(Key(key)), text);
        await settle(tester);
      }

      Future<void> see(String text) async {
        await reveal(tester, find.text(text));
        expect(find.text(text), findsOneWidget);
      }

      await pumpApp(tester, api);
      ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider).push('/perfil/ficha');
      await settle(tester);
      // Sin objetivo elegido, lo que escribió; el peso, el de su último check-in.
      await see('Bajar 5 kg y ganar fuerza');
      await see('Rodilla derecha');
      expect(find.text('Confirmada por Karla Mendoza'), findsOneWidget);

      // Agregar el hombro.
      await tap(find.byKey(const Key('ficha-injury-add')));
      await tap(find.byKey(const Key('ficha-opt-joint-hombro')));
      await tap(find.byKey(const Key('ficha-opt-side-izquierda')));
      await type('ficha-input-injury', 'Me tira al levantar el brazo');
      await tap(find.byKey(const Key('ficha-sheet-save')));
      expect(api.calls('POST', '/api/me/injuries').single.json, {
        'joint': 'hombro',
        'side': 'izquierda',
        'description': 'Me tira al levantar el brazo',
      });
      await see('Hombro izquierdo');

      // Resolverlo y que vuelva.
      final hombro = find.byKey(Key('ficha-injury-${ids['hombro']}'));
      await tap(hombro);
      await tap(find.byKey(const Key('ficha-injury-resolve')));
      expect(find.text('Hombro izquierdo'), findsNothing);
      await tap(find.byKey(const Key('ficha-injuries-resolved')));
      await tap(hombro);
      await tap(find.byKey(const Key('ficha-injury-reopen')));
      expect(find.text('Volvió a la lista.'), findsOneWidget);
      await tester.pump(const Duration(seconds: 5));

      // La rodilla de Karla: el botón no está; corregir el texto sí.
      await tap(find.byKey(Key('ficha-injury-${ids['rodilla']}')));
      expect(find.byKey(const Key('ficha-injury-resolve')), findsNothing);
      await type('ficha-input-injury', 'Me molesta al subir y bajar');
      await tap(find.byKey(const Key('ficha-sheet-save')));
      await see('Me molesta al subir y bajar');
      await tester.pump(const Duration(seconds: 5));

      // Días y peso.
      await tap(find.byKey(const Key('ficha-edit-time')));
      await tap(find.byKey(const Key('ficha-opt-days-5')));
      await tap(find.byKey(const Key('ficha-sheet-save')));
      await see('5 días por semana');
      await tester.pump(const Duration(seconds: 5));
      await tap(find.byKey(const Key('ficha-edit-body')));
      // Sin peso en la ficha: el del check-in se sugiere, no se manda.
      await tap(find.byKey(const Key('ficha-sheet-save')));
      expect(api.calls('PATCH', '/api/me/profile').length, 1);
      await see('162 cm · 66.5 kg · 31 años · Mujer');
      await tester.pump(const Duration(seconds: 5));
    });
  });
}
