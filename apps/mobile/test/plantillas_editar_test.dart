import 'package:easygym/app.dart';
import 'package:easygym/models/diet.dart';
import 'package:easygym/models/training.dart';
import 'package:easygym/pro/api_pro.dart';
import 'package:easygym/pro/library.dart';
import 'package:easygym/pro/models.dart' show DraftKind;
import 'package:easygym/state/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Plantillas a mano, sin la IA: cambiarles el nombre, duplicarlas y borrarlas desde la plantilla.
void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tester.ensureVisible(f);
    await settle(tester, 4);
    await tester.tap(f, warnIfMissed: false);
    await settle(tester);
  }

  /// La biblioteca en Plantillas y, con [open], esa plantilla abierta.
  Future<void> openTemplate(WidgetTester tester, String open, {String role = 'owner'}) async {
    await pumpApp(tester, proApi(role: role), size: const Size(412, 915));
    router(tester).go('/pro/biblioteca');
    await settle(tester);
    await tap(tester, find.text('Plantillas'));
    await tap(tester, find.byKey(Key('template-$open')));
  }

  Future<void> menu(WidgetTester tester, String action) async {
    await tap(tester, find.byKey(const Key('template-menu')));
    await tap(tester, find.byKey(Key('template-$action')));
  }

  /// Con el aviso que se cierra solo al final (sin temporizadores pendientes).
  void testTemplate(String name, Future<void> Function(WidgetTester tester) body) => testWidgets(name, (tester) async {
    await body(tester);
    await tester.pump(const Duration(seconds: 6));
  });

  group('Plantillas a mano', () {
    testTemplate('el menú tiene cambiar nombre, duplicar y borrar', (tester) async {
      await openTemplate(tester, 'tpl-fullbody');
      await tap(tester, find.byKey(const Key('template-menu')));
      expect(find.text('Cambiar nombre'), findsOneWidget);
      expect(find.text('Duplicar'), findsOneWidget);
      expect(find.text('Borrar'), findsOneWidget);
    });

    testTemplate('cambiar el nombre: la hoja trae el actual y no guarda vacío ni igual', (tester) async {
      await openTemplate(tester, 'tpl-fullbody');
      await menu(tester, 'rename');
      expect(find.byKey(const Key('template-rename-sheet')), findsOneWidget);
      final field = find.byKey(const Key('template-rename-field'));
      expect(tester.widget<TextField>(field).controller!.text, 'Full body 3 días');
      Finder save() => find.byKey(const Key('template-rename-save'));

      await tester.enterText(field, '   ');
      await settle(tester, 4);
      await tester.tap(save(), warnIfMissed: false);
      await settle(tester);
      expect(find.byKey(const Key('template-rename-sheet')), findsOneWidget);

      await tester.enterText(field, 'Full body para empezar');
      await settle(tester, 4);
      await tap(tester, save());
      expect(find.byKey(const Key('template-rename-sheet')), findsNothing);
      expect(find.text('Listo: ahora se llama «Full body para empezar».'), findsOneWidget);
      expect(find.text('Full body para empezar'), findsWidgets);

      router(tester).pop();
      await settle(tester);
      expect(find.text('Full body para empezar'), findsOneWidget);
      expect(find.text('Full body 3 días'), findsNothing);
    });

    testTemplate('duplicar abre la copia, y las dos quedan en la biblioteca', (tester) async {
      await openTemplate(tester, 'tpl-fullbody');
      await menu(tester, 'duplicate');
      expect(find.text('Copia lista: «Full body 3 días (copia)».'), findsOneWidget);
      final at = GoRouterState.of(tester.element(find.byKey(const Key('template-detail')))).uri;
      expect(at.path, startsWith('/pro/biblioteca/plantilla/tpl-fullbody-copia'));
      expect(find.text('Full body 3 días (copia)'), findsOneWidget);
      // Con el mismo contenido.
      await scrollTo(tester, find.text('Sentadilla goblet con kettlebell'), const Key('template-detail'));
      expect(find.text('Sentadilla goblet con kettlebell'), findsOneWidget);

      // Se reemplazó la pantalla: atrás vuelve a la biblioteca, con las dos.
      router(tester).pop();
      await settle(tester);
      expect(find.text('Full body 3 días'), findsOneWidget);
      expect(find.text('Full body 3 días (copia)'), findsOneWidget);
    });

    testTemplate('borrar pregunta antes; si cancela no pasa nada', (tester) async {
      await openTemplate(tester, 'tpl-fullbody');
      await menu(tester, 'delete');
      expect(find.text('¿Borrar «Full body 3 días»?'), findsOneWidget);
      expect(find.textContaining('lo siguen teniendo igual'), findsOneWidget);
      await tap(tester, find.text('Cancelar'));
      expect(find.byKey(const Key('template-detail')), findsOneWidget);
      expect(find.text('Full body 3 días'), findsOneWidget);
    });

    testTemplate('borrar: vuelve a la biblioteca y ya no está', (tester) async {
      await openTemplate(tester, 'tpl-fullbody');
      await menu(tester, 'delete');
      await tap(tester, find.text('Borrar').last);
      expect(find.text('Borraste la rutina «Full body 3 días».'), findsOneWidget);
      expect(find.byKey(const Key('template-detail')), findsNothing);
      await settle(tester, 40);
      expect(find.byKey(const Key('template-tpl-fullbody')), findsNothing);
      expect(find.byKey(const Key('template-tpl-deficit')), findsOneWidget);
    });

    testTemplate('una dieta también: «Borraste la dieta…»', (tester) async {
      await openTemplate(tester, 'tpl-deficit');
      await menu(tester, 'delete');
      await tap(tester, find.text('Borrar').last);
      expect(find.textContaining('Borraste la dieta'), findsOneWidget);
    });

    testTemplate('el nutricionista no edita rutinas, pero sí sus dietas', (tester) async {
      await openTemplate(tester, 'tpl-fullbody', role: 'nutritionist');
      expect(find.byKey(const Key('template-menu')), findsNothing);
      router(tester).pop();
      await settle(tester);
      await tap(tester, find.byKey(const Key('template-tpl-deficit')));
      expect(find.byKey(const Key('template-menu')), findsOneWidget);
    });

    testTemplate('a 360 dp con la letra al 130 %, el menú y la hoja entran', (tester) async {
      await pumpApp(tester, proApi(), size: const Size(360, 780), textScale: 1.3);
      router(tester).go('/pro/biblioteca/plantilla/tpl-fullbody');
      await settle(tester);
      await menu(tester, 'rename');
      expect(find.byKey(const Key('template-rename-save')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    test('la API: PATCH con el nombre, POST …/duplicate y DELETE, en rutinas y en dietas', () async {
      final routine = {
        'id': 'r1',
        'name': 'Torso / Pierna',
        'isTemplate': true,
        'clientId': null,
        'createdBy': {'id': 'k', 'name': 'Karla', 'kind': 'person'},
        'days': [],
      };
      final diet = {
        'id': 'd1',
        'name': 'Plantilla · 1800 kcal',
        'isTemplate': true,
        'clientId': null,
        'kcalTarget': 1800,
        'proteinG': 113,
        'carbsG': 202,
        'fatG': 60,
        'meals': [
          {'id': 'm1', 'order': 0, 'name': 'Desayuno', 'time': '07:30', 'exchanges': {}},
        ],
      };
      final api = demoApi()
        ..on('PATCH', '/api/routines/r1', (r) => {...routine, 'name': r.json['name']})
        ..on('POST', '/api/routines/r1/duplicate', (_) => FakeResponse(201, {...routine, 'id': 'r2', 'name': 'Torso / Pierna (copia)'}))
        ..on('DELETE', '/api/routines/r1', (_) => FakeResponse(204, null))
        ..on('PATCH', '/api/diets/d1', (r) => {...diet, 'name': r.json['name']})
        ..on('POST', '/api/diets/d1/duplicate', (_) => FakeResponse(201, {...diet, 'id': 'd2', 'name': 'Plantilla · 1800 kcal (copia)'}))
        ..on('DELETE', '/api/diets/d1', (_) => FakeResponse(204, null));
      final repo = ApiProRepository(fakeServices(api).api);
      final r = LibraryTemplate.routine(Routine.fromJson(routine));
      final rRenamed = await repo.renameTemplate(r, 'Torso y pierna');
      expect(api.calls('PATCH', '/api/routines/r1').single.json, {'name': 'Torso y pierna'});
      expect((rRenamed.kind, rRenamed.id, rRenamed.name), (TemplateKind.routine, 'r1', 'Torso y pierna'));
      final rCopy = await repo.duplicateTemplate(r);
      expect((rCopy.kind, rCopy.id, rCopy.name), (TemplateKind.routine, 'r2', 'Torso / Pierna (copia)'));
      await repo.deleteTemplate(r);
      expect(api.calls('DELETE', '/api/routines/r1'), hasLength(1));

      final d = LibraryTemplate.diet(Diet.fromJson(diet));
      final renamed = await repo.renameTemplate(d, 'Déficit suave');
      expect(api.calls('PATCH', '/api/diets/d1').single.json, {'name': 'Déficit suave'});
      expect((renamed.kind, renamed.name, renamed.detail), (TemplateKind.diet, 'Déficit suave', '1800 kcal · 1 comida'));
      final dCopy = await repo.duplicateTemplate(d);
      expect((dCopy.kind, dCopy.id), (TemplateKind.diet, 'd2'));
      await repo.deleteTemplate(d);
      expect(api.calls('DELETE', '/api/diets/d1'), hasLength(1));
    });
  });

  group('Editar a mano una plantilla (mesa de trabajo)', () {
    Finder firstRow() => find.byWidgetPredicate((w) {
      final k = w.key;
      return k is ValueKey<String> && k.value.startsWith('row-');
    }).first;

    testTemplate('rutina: abre la mesa sobre la plantilla, se quita un ejercicio y se guarda en ella', (tester) async {
      await openTemplate(tester, 'tpl-fullbody');
      await tap(tester, find.byKey(const Key('template-menu')));
      expect(find.text('Editar a mano'), findsOneWidget);
      await tap(tester, find.byKey(const Key('template-edit')));
      await settle(tester, 30);
      expect(router(tester).state.uri.queryParameters['editar'], '1');
      expect(find.text('Editar Full body 3 días'), findsOneWidget);
      expect(find.byKey(const Key('edit-hint')), findsOneWidget);

      // Sin cambios no hay nada que guardar: lo dice para una plantilla, sin cliente a quien avisar.
      await tap(tester, find.text('Listo').last);
      expect(find.byKey(const Key('adjust-hint')), findsOneWidget);
      expect(find.text('Cambia algo y guárdalo: los planes que ya salieron de ella no cambian.'), findsOneWidget);
      expect(find.textContaining('le llega con aviso'), findsNothing);

      // Volver a «Editar a mano» retoma la misma mesa.
      final services = ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(servicesProvider);
      final again = await services.ai.editTemplate('tpl-fullbody', DraftKind.routine, name: 'Full body 3 días');
      expect(router(tester).state.uri.queryParameters['id'], again);

      await tap(tester, find.byKey(const Key('draft-edit')));
      final row = firstRow();
      await tester.ensureVisible(row);
      await settle(tester, 4);
      await tester.drag(row, const Offset(-600, 0));
      await settle(tester, 30);
      await tap(tester, find.text('Listo').last);
      final save = find.byKey(const Key('to-assign'));
      expect(find.descendant(of: save, matching: find.text('Guardar en la plantilla')), findsOneWidget);
      await tap(tester, save);
      await settle(tester, 30);
      expect(find.text('Guardada en tu biblioteca'), findsOneWidget);
    });

    testTemplate('una dieta con solo menú de ejemplo no se edita en la mesa (no tiene alimentos de la tabla)', (tester) async {
      await openTemplate(tester, 'tpl-deficit', role: 'nutritionist');
      await tap(tester, find.byKey(const Key('template-menu')));
      expect(find.text('Cambiar nombre'), findsOneWidget);
      expect(find.text('Editar a mano'), findsNothing);
    });
  });
}
