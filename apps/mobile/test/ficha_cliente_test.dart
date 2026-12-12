import 'package:easygym/app.dart';
import 'package:easygym/pro/api_pro.dart';
import 'package:easygym/pro/insights.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/ui/fx/kit.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// La ficha del cliente desde Clientes: su estado (#58), su plan, su progreso y sus check-ins, que se revisan y
/// comentan en la app.
void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  // Karla es entrenadora; Lucía no tiene nutricionista.
  Future<void> openLucia(WidgetTester tester, {Size? size, double textScale = 1, String role = 'trainer'}) async {
    await pumpApp(tester, proApi(role: role), withServices: demo4, size: size ?? const Size(412, 915), textScale: textScale);
    router(tester).push('/pro/cliente/lucia?nombre=Lucía Fernández');
    await settle(tester);
  }

  group('Ficha del cliente', () {
    testWidgets('estado, plan, quién lo lleva y cuánto cumple', (tester) async {
      await openLucia(tester);
      expect(find.text('Necesita atención'), findsOneWidget);
      expect(find.text('Check-in del 9 dic sin revisar'), findsOneWidget);
      expect(find.text('Torso / Pierna 4 días'), findsOneWidget);
      expect(find.text('Sin dieta'), findsOneWidget);
      // Es entrenadora y Lucía no tiene nutricionista: también puede armarle la dieta.
      expect(find.byKey(const Key('client-build-diet')), findsOneWidget);
      expect(find.byKey(const Key('client-build-routine')), findsNothing);
      expect(find.text('Últimos 7 días: entrenó 78 % · comidas —'), findsOneWidget);
      expect(find.text('Entrenador: Karla Mendoza'), findsOneWidget);
      expect(find.text('Objetivo: Bajar grasa'), findsOneWidget);
      // Sin propuesta por aprobar todavía (está en atención).
      expect(find.byKey(const Key('client-proposal')), findsNothing);
    });

    testWidgets('la dueña que solo entrena no ve «Armar dieta»', (tester) async {
      await openLucia(tester, role: 'owner');
      expect(find.text('Sin dieta'), findsOneWidget);
      expect(find.byKey(const Key('client-build-diet')), findsNothing);
    });

    testWidgets('«Armar dieta» abre el hilo con el pedido', (tester) async {
      await openLucia(tester);
      await tester.tap(find.byKey(const Key('client-build-diet')));
      await settle(tester);
      expect(tester.widget<ThreadScreen>(find.byType(ThreadScreen)).request, 'Dieta para Lucía');
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('el check-in muestra la nota, todas las medidas, las fotos y el comentario ya dejado', (tester) async {
      await openLucia(tester);
      await scrollTo(tester, find.byKey(const Key('checkin-photo-ck2-0')), const Key('client-progress'));
      expect(find.text('66.5 kg · cintura 74 cm · cadera 96 cm'), findsOneWidget);
      expect(find.text('«La rodilla me molesta al bajar escaleras.»'), findsOneWidget);
      expect(find.byKey(const Key('checkin-review-open-ck2')), findsOneWidget);
      await scrollTo(tester, find.byKey(const Key('checkin-review-ck1')), const Key('client-progress'));
      expect(find.text('¡Vas muy bien! Sigue así con las comidas.'), findsOneWidget);
      expect(find.text('Comentario de Karla'), findsOneWidget);
    });

    testWidgets('revisar: el comentario es obligatorio, se manda y la ficha cambia', (tester) async {
      await openLucia(tester);
      await scrollTo(tester, find.byKey(const Key('checkin-review-open-ck2')), const Key('client-progress'));
      await tester.tap(find.byKey(const Key('checkin-review-open-ck2')));
      await settle(tester);
      expect(find.byKey(const Key('review-sheet')), findsOneWidget);
      // Vacío no se manda.
      expect(tester.widget<BrandButton>(find.byKey(const Key('review-send'))).onTap, isNull);
      await tester.tap(find.text('Hablemos de la molestia antes del próximo entreno.'));
      await tester.pump();
      expect(tester.widget<BrandButton>(find.byKey(const Key('review-send'))).onTap, isNotNull);
      await tester.enterText(find.byKey(const Key('review-input')), 'Cambiemos la sentadilla por prensa esta semana.');
      await tester.tap(find.byKey(const Key('review-send')));
      await settle(tester);
      expect(find.text('Revisado: a Lucía le llega tu comentario.'), findsOneWidget);
      expect(find.byKey(const Key('review-sheet')), findsNothing);
      await tester.drag(find.byKey(const Key('client-progress')), const Offset(0, 3000));
      await settle(tester);
      // La ficha se vuelve a pedir: ya no está en atención, ahora manda la propuesta.
      expect(find.text('Propuesta por aprobar'), findsOneWidget);
      expect(find.byKey(const Key('client-proposal')), findsOneWidget);
      await scrollTo(tester, find.byKey(const Key('checkin-review-ck2')), const Key('client-progress'));
      expect(find.text('Cambiemos la sentadilla por prensa esta semana.'), findsOneWidget);
      expect(find.byKey(const Key('checkin-review-open-ck2')), findsNothing);
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('desde Clientes, también el que no tiene plan abre su ficha', (tester) async {
      await pumpApp(tester, proApi(), withServices: demo4);
      router(tester).go('/pro/clientes');
      await settle(tester);
      await scrollTo(tester, find.byKey(const Key('client-sofia')), const Key('pro-clients'));
      await tester.tap(find.byKey(const Key('client-sofia')));
      await settle(tester);
      expect(find.byKey(const Key('client-progress')), findsOneWidget);
      expect(find.byType(ThreadScreen), findsNothing);
    });
  });

  group('Con la API', () {
    test('la lista usa el estado de la API y, si no viene, lo deduce', () async {
      final api = FakeApi()
        ..on('GET', '/api/clients', (_) => [
          {
            'person': {'id': 'a', 'name': 'Ana Ruiz'},
            'routine': {'id': 'r', 'name': 'Full body'},
            'lastWorkoutAt': DateTime.now().toIso8601String(),
            'state': 'propuesta',
            'stateDetail': 'Cambiar sentadilla por prensa',
          },
          {
            'person': {'id': 'b', 'name': 'Beto Díaz'},
            'routine': {'id': 'r', 'name': 'Full body'},
            'state': 'al_dia',
            'stateDetail': null,
          },
          {
            'person': {'id': 'c', 'name': 'Carla Paz'},
            'routine': null,
          },
        ]);
      final rows = await ApiProRepository(fakeServices(api).api).clients();
      expect([for (final r in rows) (r.state, r.detail)], [
        (ClientState.proposal, 'Cambiar sentadilla por prensa'),
        (ClientState.onTrack, 'Full body'),
        (ClientState.noPlan, 'Sin rutina'),
      ]);
    });

    test('la ficha y la revisión', () async {
      final api = FakeApi()
        ..on('GET', '/api/clients/u1', (_) => {
          'person': {'id': 'u1', 'name': 'Ana Ruiz'},
          'state': 'atencion',
          'stateDetail': 'No entrena hace 7 días o más',
          'routine': {'id': 'r', 'name': 'Full body'},
          'diet': {'id': 'd', 'name': 'Déficit suave'},
          'trainer': {'id': 't', 'name': 'Karla Mendoza'},
          'nutritionist': {'id': 'n', 'name': 'Rosa Paredes'},
          'compliance': {'workout': 42.4, 'diet': 80},
          'goal': null,
        })
        ..on('POST', '/api/checkins/ck9/review', (r) => {
          'id': 'ck9',
          'date': '2026-12-09',
          'measurements': {'waistCm': 80},
          'photoUrls': <String>[],
          'review': {'comment': r.json['comment'], 'by': {'id': 't', 'name': 'Karla Mendoza'}, 'at': '2026-12-10T10:00:00Z'},
        });
      final repo = ApiInsightsRepository(fakeServices(api).api);
      final s = await repo.client('u1');
      expect((s.state, s.stateDetail, s.routine, s.diet, s.trainer, s.nutritionist, s.workoutPct, s.dietPct), (
        ClientState.attention,
        'No entrena hace 7 días o más',
        'Full body',
        'Déficit suave',
        'Karla Mendoza',
        'Rosa Paredes',
        42,
        80,
      ));
      final c = await repo.review('ck9', 'Bien');
      expect(c.reviewed, isTrue);
      expect(c.checkin.review?.comment, 'Bien');
      expect(c.checkin.measurements['waistCm'], 80);
      expect(api.requests.last.json, {'comment': 'Bien'});
    });
  });

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    testWidgets('la ficha sin desbordes y tocable para TalkBack ($name)', (tester) async {
      final sem = tester.ensureSemantics();
      await openLucia(tester, size: size, textScale: scale);
      expectButtonsActionable(tester, 'ficha');
      await scrollTo(tester, find.byKey(const Key('checkin-review-open-ck2')), const Key('client-progress'));
      expectButtonsActionable(tester, 'check-ins');
      await tester.tap(find.byKey(const Key('checkin-review-open-ck2')));
      await settle(tester);
      expectButtonsActionable(tester, 'revisar');
      sem.dispose();
    });
  }
}
