import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/ui/fx/kit.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/ficha_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// «Mi ficha» desde Perfil: el cliente y el directo corrigen sus datos y sus lesiones sin pedírselo a la IA.
void main() {
  setUpAll(initFormats);

  /// Como testWidgets, dejando que el aviso de «Guardado.» se vaya antes de cerrar.
  void testFicha(String name, Future<void> Function(WidgetTester tester) body) => testWidgets(name, (tester) async {
    await body(tester);
    await tester.pump(const Duration(seconds: 5));
  });

  Future<void> go(WidgetTester tester, String path) async {
    ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider).push(path);
    await settle(tester);
  }

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tapIn(tester, f);
    await settle(tester, 40);
  }

  Future<FakeApi> openFicha(WidgetTester tester, {FakeApi? api, bool ficha = true}) async {
    final a = api ?? clientApi();
    if (ficha) withFicha(a);
    await pumpApp(tester, a);
    await go(tester, '/perfil');
    await tap(tester, find.byKey(const Key('go-ficha')));
    return a;
  }

  Map<String, dynamic> lastBody(FakeApi api, String method, String path) => api.calls(method, path).last.json;

  testFicha('el cliente la abre desde Perfil y ve cada dato con lo que tiene', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 12, 10)), () async {
      await openFicha(tester);
      expect(find.text('Mi ficha'), findsOneWidget);
      // Un objetivo que no está en la ficha guiada (lo puso su profesional) se ve igual.
      for (final t in [
        'Mantenerme',
        'Entreno a veces',
        'En casa · mancuernas y banda elástica',
        '3 días por semana · 45 min',
        'Lactosa',
        'Comida de casa y almuerzo de táper · sin hígado',
        '162 cm · 64.5 kg · 32 años · Mujer',
      ]) {
        await reveal(tester, find.text(t));
        expect(find.text(t), findsOneWidget);
      }
      // Lesiones: las activas a la vista, la resuelta guardada.
      await reveal(tester, find.text('Rodilla derecha'));
      expect(find.text('Rodilla derecha'), findsOneWidget);
      expect(find.text('Confirmada por Karla Mendoza'), findsOneWidget);
      expect(find.text('Hombro izquierdo'), findsOneWidget);
      expect(find.text('Tobillo'), findsNothing);
      await reveal(tester, find.text('Ver las resueltas (1)'));
      expect(find.text('Ver las resueltas (1)'), findsOneWidget);
      expectButtonsActionable(tester, 'mi ficha');
    });
  });

  testFicha('el profesional no ve «Mi ficha» en su perfil', (tester) async {
    await pumpApp(tester, proApi());
    await go(tester, '/perfil');
    expect(find.byKey(const Key('go-ficha')), findsNothing);
  });

  testFicha('el directo también la tiene', (tester) async {
    final api = directApi()
      ..on('GET', '/api/me/coach', (_) => {'adjustments': <Object>[], 'declined': <Object>[]})
      ..on('GET', '/api/me/subscription', (_) => {'status': 'trial', 'trialEndsAt': '2026-12-30T00:00:00Z'});
    await openFicha(tester, api: api);
    expect(find.textContaining('tu entrenador IA'), findsOneWidget);
    expect(find.text('Rodilla derecha'), findsOneWidget);
  });

  testFicha('días y tiempo: manda solo lo que cambió y la fila se actualiza', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-edit-time')));
    // Sin cambios no se guarda.
    expect(tester.widget<BrandButton>(find.byKey(const Key('ficha-sheet-save'))).onTap, isNull);
    await tap(tester, find.byKey(const Key('ficha-opt-days-5')));
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(lastBody(api, 'PATCH', '/api/me/profile'), {'daysPerWeek': 5});
    await reveal(tester, find.text('5 días por semana · 45 min'));
    expect(find.text('5 días por semana · 45 min'), findsOneWidget);
    expect(find.text('Guardado.'), findsOneWidget);
  });

  testFicha('cambiar la experiencia no toca el objetivo que puso el profesional', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-edit-level')));
    await tap(tester, find.byKey(const Key('ficha-opt-level-avanzado')));
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(lastBody(api, 'PATCH', '/api/me/profile'), {'level': 'avanzado'});
    await reveal(tester, find.text('Entreno hace años'));
    expect(find.text('Entreno hace años'), findsOneWidget);
    await reveal(tester, find.text('Mantenerme'));
    expect(find.text('Mantenerme'), findsOneWidget);
  });

  testFicha('borrar el peso lo manda vacío y un dato fuera de rango no se guarda', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-edit-body')));
    await tester.enterText(find.byKey(const Key('ficha-input-height')), '30');
    await settle(tester);
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(find.byKey(const Key('ficha-body-error')), findsOneWidget);
    expect(api.calls('PATCH', '/api/me/profile'), isEmpty);
    await tester.enterText(find.byKey(const Key('ficha-input-height')), '162');
    await settle(tester);
    await tester.enterText(find.byKey(const Key('ficha-input-weight')), '');
    await settle(tester);
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(lastBody(api, 'PATCH', '/api/me/profile'), {'weightKg': null});
  });

  testFicha('en un gym no pregunta qué tiene y guarda todo el equipo', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-edit-place')));
    await tap(tester, find.byKey(const Key('ficha-opt-places-gym')));
    expect(find.byKey(const Key('ficha-opt-items-banda')), findsNothing);
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    final eq = lastBody(api, 'PATCH', '/api/me/profile')['equipment'] as Map;
    expect(eq['places'], ['gym', 'casa']);
    expect((eq['items'] as List), contains('maquina'));
    expect(eq['notes'], 'Mancuernas de 4 kg');
  });

  testFicha('alergias: «Ninguna» las quita todas', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-edit-allergies')));
    await tap(tester, find.byKey(const Key('ficha-opt-allergies-ninguna')));
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(lastBody(api, 'PATCH', '/api/me/profile'), {'allergies': <String>[]});
    await reveal(tester, find.text('Ninguna'));
    expect(find.text('Ninguna'), findsOneWidget);
  });

  testFicha('una molestia suya: la da por resuelta y luego vuelve', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-injury-inj-hombro')));
    await tap(tester, find.byKey(const Key('ficha-injury-resolve')));
    expect(lastBody(api, 'PATCH', '/api/me/injuries/inj-hombro'), {'status': 'resuelta'});
    expect(find.text('Listo, ya no te molesta.'), findsOneWidget);
    expect(find.text('Hombro izquierdo'), findsNothing);
    await tap(tester, find.byKey(const Key('ficha-injuries-resolved')));
    expect(find.text('Hombro izquierdo'), findsOneWidget);
    await tap(tester, find.byKey(const Key('ficha-injury-inj-hombro')));
    await tap(tester, find.byKey(const Key('ficha-injury-reopen')));
    expect(lastBody(api, 'PATCH', '/api/me/injuries/inj-hombro'), {'status': 'activa'});
    expect(find.text('Volvió a la lista.'), findsOneWidget);
  });

  testFicha('la que confirmó su profesional: corrige el texto, pero no la da por resuelta', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-injury-inj-rodilla')));
    expect(find.byKey(const Key('ficha-injury-resolve')), findsNothing);
    expect(find.text('Solo tu profesional la da por resuelta.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('ficha-input-injury')), 'Me molesta al subir y bajar');
    await settle(tester);
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(lastBody(api, 'PATCH', '/api/me/injuries/inj-rodilla'), {'description': 'Me molesta al subir y bajar'});
    expect(find.text('Me molesta al subir y bajar'), findsOneWidget);
  });

  testFicha('agregar una molestia: zona, lado y lo que siente', (tester) async {
    final api = await openFicha(tester);
    await tap(tester, find.byKey(const Key('ficha-injury-add')));
    expect(tester.widget<BrandButton>(find.byKey(const Key('ficha-sheet-save'))).onTap, isNull);
    await tap(tester, find.byKey(const Key('ficha-opt-joint-espalda_baja')));
    // La espalda baja no tiene lado.
    expect(find.byKey(const Key('ficha-opt-side-izquierda')), findsNothing);
    await tap(tester, find.byKey(const Key('ficha-opt-joint-codo')));
    await tap(tester, find.byKey(const Key('ficha-opt-side-derecha')));
    await tester.enterText(find.byKey(const Key('ficha-input-injury')), 'Duele al empujar');
    await settle(tester);
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(lastBody(api, 'POST', '/api/me/injuries'), {'joint': 'codo', 'side': 'derecha', 'description': 'Duele al empujar'});
    expect(find.text('Codo derecho'), findsOneWidget);
    expect(find.text('Molestia agregada.'), findsOneWidget);
  });

  testFicha('si la API no guarda, lo dice y la ficha queda como estaba', (tester) async {
    final api = clientApi();
    withFicha(api);
    api.on('PATCH', '/api/me/profile', (_) => const FakeResponse(500, {'error': {'code': 'internal', 'message': 'No pudimos guardar.'}}));
    await openFicha(tester, api: api, ficha: false);
    await tap(tester, find.byKey(const Key('ficha-edit-time')));
    await tap(tester, find.byKey(const Key('ficha-opt-minutes-60')));
    await tap(tester, find.byKey(const Key('ficha-sheet-save')));
    expect(find.text('No pudimos guardar.'), findsOneWidget);
    await reveal(tester, find.text('3 días por semana · 45 min'));
    expect(find.text('3 días por semana · 45 min'), findsOneWidget);
  });
}
