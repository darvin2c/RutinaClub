import 'package:easygym/app.dart';
import 'package:easygym/pro/api_pro.dart';
import 'package:easygym/pro/library.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:easygym/ui/fx/kit.dart' show Pill;
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// La biblioteca del profesional: ejercicios, alimentos de las Tablas Peruanas con sus macros por
/// porción y las plantillas (verlas y usar una rutina como base en Crear con IA).
/// Los servicios de la prueba, con la biblioteca contra la API simulada.
Services withApiPro(Services b) => Services(
  api: b.api,
  secure: b.secure,
  local: b.local,
  push: b.push,
  pro: ApiProRepository(b.api),
  ai: b.ai,
  dictation: b.dictation,
  insights: b.insights,
  catalog: b.catalog,
  billing: b.billing,
  coach: b.coach,
);

void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tester.ensureVisible(f);
    await settle(tester, 4);
    await tester.tap(f, warnIfMissed: false);
    await settle(tester);
  }

  Future<void> openLibrary(WidgetTester tester, {Size? size, double? scale}) async {
    await pumpApp(tester, proApi(), size: size, textScale: scale);
    router(tester).go('/pro/biblioteca');
    await settle(tester);
  }

  group('Biblioteca', () {
    testWidgets('alimentos: busca sin tildes y muestra los macros de la porción que elijas', (tester) async {
      await openLibrary(tester);
      expect(find.text('Ejercicios con su técnica, para tus rutinas.'), findsOneWidget);
      await tap(tester, find.text('Alimentos'));
      expect(find.text('Las Tablas Peruanas y tus recetas. Calorías por 100 g; toca uno para ver sus porciones.', skipOffstage: false), findsOneWidget);
      expect(find.byKey(const Key('food-f-arroz-pollo')), findsOneWidget);

      await tester.enterText(find.byKey(const Key('library-search')), 'platano');
      await settle(tester, 12); // la espera de 300 ms antes de buscar
      expect(find.text('Plátano de seda'), findsOneWidget);
      expect(find.text('Arroz con pollo'), findsNothing);

      await tester.enterText(find.byKey(const Key('library-search')), 'zzz');
      await settle(tester, 12);
      expect(find.textContaining('No encontramos «zzz»'), findsOneWidget);

      await tester.enterText(find.byKey(const Key('library-search')), 'arroz');
      await settle(tester, 12);
      await tap(tester, find.byKey(const Key('food-f-arroz-pollo')));
      expect(find.byKey(const Key('food-detail')), findsOneWidget);
      // 1 plato = 450 g: 142 kcal por 100 g × 4,5.
      expect(find.text('639 kcal'), findsOneWidget);
      expect(find.text('en 1 plato (450 g)'), findsOneWidget);
      expect(find.text('31.1 g'), findsOneWidget, reason: 'proteína: 6,9 × 4,5');
      await tap(tester, find.text('1/2 plato (225 g)'));
      expect(find.text('320 kcal'), findsOneWidget);
      // Siempre se puede ver por 100 g, aunque la tabla no lo traiga como porción.
      await tap(tester, find.text('100 g'));
      expect(find.text('142 kcal'), findsWidgets);
      await scrollTo(tester, find.textContaining('INS/CENAN TPCA 2023'), const Key('food-detail'));
      expect(find.textContaining('INS/CENAN TPCA 2023'), findsOneWidget);
    });

    testWidgets('el buscador de ejercicios sigue en su pestaña, y cambiar de pestaña lo limpia', (tester) async {
      await openLibrary(tester);
      await tester.enterText(find.byKey(const Key('library-search')), 'cuadriceps');
      await settle(tester, 4);
      expect(find.text('Prensa de piernas'), findsOneWidget);
      expect(find.text('Hip thrust en máquina'), findsNothing);
      await tap(tester, find.text('Alimentos'));
      await tap(tester, find.text('Ejercicios'));
      expect(find.text('Hip thrust en máquina'), findsOneWidget);
    });

    testWidgets('un ejercicio abre su ficha: músculos, pasos y consejos, sin series ni marca del plan', (tester) async {
      await openLibrary(tester);
      await tap(tester, find.text('Peso muerto rumano con mancuernas'));
      expect(find.byKey(const Key('exercise-detail')), findsOneWidget);
      expect(find.byKey(const Key('muscle-primary')), findsOneWidget);
      expect(find.byKey(const Key('exercise-plan')), findsNothing);
      await scrollTo(tester, find.text('Cómo se hace'), const Key('exercise-detail'));
      expect(find.text('De pie, con una mancuerna en cada mano.'), findsOneWidget);
      await scrollTo(tester, find.byKey(const Key('exercise-mistakes')), const Key('exercise-detail'));
      expect(find.text('Nunca redondees la espalda.'), findsOneWidget);
    });

    testWidgets('con la API: la ficha usa los pasos y consejos que trae /api/exercises', (tester) async {
      final api = proApi();
      api.on('GET', '/api/exercises', (_) => FakeResponse(200, [
        {
          'id': 'e1',
          'name': 'Remo con mancuerna a una mano',
          'primaryMuscle': 'espalda',
          'secondaryMuscles': ['biceps'],
          'equipment': 'mancuernas',
          'level': 'principiante',
          'instructions': ['Apoya una mano y una rodilla en una silla.', 'Lleva la mancuerna hacia la cadera.'],
          'tips': ['Mantén la espalda plana.'],
        },
      ]));
      await pumpApp(tester, api, withServices: withApiPro);
      router(tester).go('/pro/biblioteca');
      await settle(tester);
      await tap(tester, find.text('Remo con mancuerna a una mano'));
      await scrollTo(tester, find.text('Cómo se hace'), const Key('exercise-detail'));
      expect(find.text('Apoya una mano y una rodilla en una silla.'), findsOneWidget);
    });

    testWidgets('al volver a Alimentos, la lista es la de su buscador (vacío), no la de la búsqueda anterior', (tester) async {
      await openLibrary(tester);
      await tap(tester, find.text('Alimentos'));
      await tester.enterText(find.byKey(const Key('library-search')), 'platano');
      await settle(tester, 12);
      expect(find.text('Arroz con pollo'), findsNothing);
      await tap(tester, find.text('Ejercicios'));
      await tap(tester, find.text('Alimentos'));
      expect(find.text('Arroz con pollo'), findsOneWidget);
      expect(find.text('Plátano de seda', skipOffstage: false), findsOneWidget);
    });

    testWidgets('si no cargan los ejercicios, se reintenta deslizando hacia abajo', (tester) async {
      var fail = true;
      final api = proApi()
        ..on('GET', '/api/exercises', (_) {
          if (fail) {
            fail = false;
            return FakeResponse(500, {'error': {'code': 'boom', 'message': 'falló'}});
          }
          return [{'id': 'e1', 'name': 'Prensa de piernas', 'primaryMuscle': 'cuadriceps', 'equipment': 'maquina', 'level': 'principiante'}];
        });
      await pumpApp(tester, api, withServices: withApiPro);
      router(tester).go('/pro/biblioteca');
      await settle(tester);
      expect(find.textContaining('No pudimos cargar esto'), findsOneWidget);
      await tester.fling(find.byKey(const Key('pro-library')), const Offset(0, 400), 1000);
      await settle(tester, 40);
      expect(find.text('Prensa de piernas'), findsOneWidget);
    });

    testWidgets('plantillas: rutinas y dietas, verlas y usar una como base en Crear con IA', (tester) async {
      await openLibrary(tester);
      await tap(tester, find.text('Plantillas'));
      expect(find.byKey(const Key('library-search')), findsNothing);
      expect(find.text('RUTINAS'), findsOneWidget);
      expect(find.text('DIETAS'), findsOneWidget);
      expect(find.text('3 días · 9 ejercicios'), findsOneWidget);
      expect(find.text('1800 kcal · 4 comidas'), findsOneWidget);

      // Una dieta solo con menú de ejemplo se ve, pero no se usa como base: sin alimentos no se lleva a la meta de nadie.
      await tap(tester, find.byKey(const Key('template-tpl-deficit')));
      expect(find.text('Dieta base'), findsOneWidget);
      await scrollTo(tester, find.text('Desayuno'), const Key('template-detail'));
      expect(find.text('Desayuno'), findsOneWidget);
      await scrollTo(tester, find.text('Avena con leche y plátano'), const Key('template-detail'));
      expect(find.text('Avena con leche y plátano'), findsOneWidget);
      expect(find.byKey(const Key('template-use')), findsNothing);
      router(tester).pop();
      await settle(tester);

      await tap(tester, find.byKey(const Key('template-tpl-fullbody')));
      expect(find.text('Rutina base'), findsOneWidget);
      await scrollTo(tester, find.text('Sentadilla goblet con kettlebell'), const Key('template-detail'));
      expect(find.text('Sentadilla goblet con kettlebell'), findsOneWidget);
      expect(find.text('«Baja hasta donde la rodilla no moleste.»'), findsOneWidget);
      await tap(tester, find.byKey(const Key('template-use')));
      final at = GoRouterState.of(tester.element(find.byType(ThreadScreen))).uri;
      expect(at.path, '/pro/hilo');
      expect(at.queryParameters['plantilla'], 'tpl-fullbody');
      // Lo que se le pide a la IA es una frase completa (el hilo lo manda tal cual).
      expect(find.text('Arma una rutina a partir de mi plantilla «Full body 3 días».', skipOffstage: false), findsWidgets);
      expect(find.byType(ThreadScreen), findsOneWidget);
    });

    test('la API: los alimentos de a una página con el cursor, y las plantillas de rutinas y dietas', () async {
      final api = demoApi()
        ..on('GET', '/api/foods', (r) => r.query['cursor'] == null
            ? FakeResponse(200, [
                {'id': 'a', 'name': 'Plátano de seda', 'group': 'frutas', 'per100g': {'kcal': 89, 'proteinG': 1.1, 'carbsG': 22.8, 'fatG': 0.3}, 'portions': [{'label': '1 unidad', 'grams': 120}], 'source': 'INS/CENAN TPCA 2023'},
              ], {'x-next-cursor': 'c2'})
            : [
                {'id': 'b', 'name': 'Plátano bellaco', 'group': 'frutas', 'per100g': {'kcal': 122}, 'portions': [], 'source': 'INS/CENAN TPCA 2023'},
              ])
        ..on('GET', '/api/routines', (_) => [
          {'id': 'r0', 'name': 'Borrador sin cliente', 'isTemplate': false, 'createdBy': {'name': 'Karla'}, 'days': []},
          {'id': 'r1', 'name': 'Full body', 'isTemplate': true, 'createdBy': {'name': 'Karla'}, 'days': [
            {'id': 'd1', 'name': 'Día A', 'order': 1, 'exercises': [
              {'id': 'x1', 'order': 1, 'sets': 3, 'repsMin': 8, 'repsMax': 10, 'restSeconds': 90, 'exercise': {'id': 'e1', 'name': 'Prensa', 'primaryMuscle': 'cuadriceps'}},
            ]},
          ]},
        ])
        ..on('GET', '/api/diets', (_) => [
          {'id': 'd1', 'name': 'Déficit', 'isTemplate': true, 'kcalTarget': 1800, 'proteinG': 120, 'carbsG': 190, 'fatG': 60, 'meals': [{'id': 'm1', 'name': 'Desayuno', 'time': '07:30', 'order': 1}]},
        ]);
      final repo = ApiProRepository(fakeServices(api).api);
      final first = await repo.foods(' platano ');
      expect(first.items.single.name, 'Plátano de seda');
      expect(first.items.single.forGrams(120).kcal, closeTo(106.8, 0.01));
      expect(first.nextCursor, 'c2');
      expect(api.calls('GET', '/api/foods').last.query, {'q': 'platano', 'limit': '30'});
      final second = await repo.foods('platano', cursor: 'c2');
      expect(second.items.single.name, 'Plátano bellaco');
      expect(second.nextCursor, isNull);

      final templates = await repo.templates();
      expect([for (final t in templates) (t.kind, t.name, t.detail)], [
        (TemplateKind.routine, 'Full body', '1 día · 1 ejercicio'),
        (TemplateKind.diet, 'Déficit', '1800 kcal · 1 comida'),
      ]);
      // Sin clientId: las del espacio, no las de un cliente.
      expect(api.calls('GET', '/api/routines').single.query, isEmpty);
    });

    testWidgets('los alimentos: "Ver más" trae la página siguiente y un error se puede reintentar', (tester) async {
      var fail = true;
      final api = proApi()
        ..on('GET', '/api/foods', (r) {
          if (r.query['cursor'] == null) {
            return FakeResponse(200, [
              {'id': 'a', 'name': 'Arroz blanco cocido', 'group': 'cereales', 'per100g': {'kcal': 130}, 'portions': [], 'source': 'INS/CENAN TPCA 2023'},
            ], {'x-next-cursor': 'c2'});
          }
          if (fail) {
            fail = false;
            return FakeResponse(500, {'error': {'code': 'boom', 'message': 'falló'}});
          }
          return [
            {'id': 'b', 'name': 'Avena cruda', 'group': 'cereales', 'per100g': {'kcal': 380}, 'portions': [], 'source': 'INS/CENAN TPCA 2023'},
          ];
        });
      await pumpApp(tester, api, withServices: withApiPro);
      router(tester).go('/pro/biblioteca');
      await settle(tester);
      await tap(tester, find.text('Alimentos'));
      expect(find.text('Arroz blanco cocido'), findsOneWidget);
      await tap(tester, find.byKey(const Key('foods-more')));
      expect(find.text('No pudimos traer los alimentos.'), findsOneWidget);
      expect(find.text('Arroz blanco cocido'), findsOneWidget, reason: 'lo ya traído se queda');
      await tap(tester, find.byKey(const Key('foods-retry')));
      expect(find.text('Avena cruda'), findsOneWidget);
      expect(find.byKey(const Key('foods-more')), findsNothing, reason: 'no hay más páginas');
    });
  });

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    testWidgets('biblioteca sin desbordes y con todo tocable para TalkBack ($name)', (tester) async {
      final sem = tester.ensureSemantics();
      await openLibrary(tester, size: size, scale: scale);
      expectButtonsActionable(tester, 'ejercicios');
      // Las tres pestañas enteras dentro de la pantalla (antes, a 360/130 se cortaba «Ejercicios»).
      for (final label in ['Ejercicios', 'Alimentos', 'Plantillas']) {
        final pill = tester.getRect(find.ancestor(of: find.text(label), matching: find.byType(Pill)));
        final text = tester.getRect(find.text(label));
        expect(pill.left, greaterThanOrEqualTo(0), reason: label);
        expect(pill.right, lessThanOrEqualTo(size.width), reason: label);
        expect(text.left, greaterThanOrEqualTo(pill.left), reason: label);
        expect(text.right, lessThanOrEqualTo(pill.right), reason: label);
      }
      // Se achican parejas: las tres con la misma altura de letra.
      final heights = {for (final l in ['Ejercicios', 'Alimentos', 'Plantillas']) tester.getRect(find.text(l)).height.toStringAsFixed(1)};
      expect(heights, hasLength(1));
      await tap(tester, find.text('Prensa de piernas'));
      expectButtonsActionable(tester, 'ficha del ejercicio');
      await tester.tapAt(const Offset(20, 20));
      await settle(tester);
      await tap(tester, find.text('Alimentos'));
      expectButtonsActionable(tester, 'alimentos');
      await tap(tester, find.byKey(const Key('food-f-arroz-pollo')));
      expectButtonsActionable(tester, 'alimento');
      router(tester).pop();
      await settle(tester);
      await tap(tester, find.text('Plantillas'));
      expectButtonsActionable(tester, 'plantillas');
      await tap(tester, find.byKey(const Key('template-tpl-fullbody')));
      expectButtonsActionable(tester, 'rutina base');
      router(tester).pop();
      await settle(tester);
      await tap(tester, find.byKey(const Key('template-tpl-deficit')));
      expectButtonsActionable(tester, 'dieta base');
      sem.dispose();
    });
  }
}
