import 'package:easygym/app.dart';
import 'package:easygym/catalog/fake.dart';
import 'package:easygym/catalog/models.dart';
import 'package:easygym/state/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/phase4.dart';

/// El catálogo de muestra que anota lo que se reporta y lo que se guarda.
class _SpyCatalog extends FakeCatalogRepository {
  _SpyCatalog({super.me}) : super(pace: Duration.zero);
  final reports = <(String, String, String?)>[];
  ProProfile? saved;

  @override
  Future<void> report(String reviewId, {required String reason, String? note}) async =>
      reports.add((reviewId, reason, note));

  @override
  Future<ProProfile> saveProfile(ProProfile profile) async => saved = await super.saveProfile(profile);
}

Services Function(Services) _with(_SpyCatalog spy) => (b) {
  final d = demo4(b);
  return Services(
    api: d.api,
    secure: d.secure,
    local: d.local,
    push: d.push,
    pro: d.pro,
    ai: d.ai,
    dictation: d.dictation,
    insights: d.insights,
    catalog: spy,
    billing: d.billing,
    coach: d.coach,
  );
};

/// El catálogo: filtros por especialidad y puntuación, idiomas del perfil y reportar una reseña.
void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  Future<void> go(WidgetTester tester, String path, {bool push = true}) async {
    push ? router(tester).push(path) : router(tester).go(path);
    await settle(tester);
  }

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tester.ensureVisible(f);
    await settle(tester, 4);
    await tester.tap(f, warnIfMissed: false);
    await settle(tester);
  }

  group('la búsqueda', () {
    test('copyWith pone y quita la especialidad y la puntuación, y las manda a la API', () {
      const q = CatalogQuery();
      expect(q.isEmpty, isTrue);
      final f = q.copyWith(specialty: 'fuerza', minRating: 4.5);
      expect(f.isEmpty, isFalse);
      expect(f.toQuery(), containsPair('specialty', 'fuerza'));
      expect(f.toQuery(), containsPair('minRating', 4.5));
      expect(f.toQuery().containsKey('available'), isFalse, reason: 'la API no tiene ese parámetro');
      expect(f.copyWith(q: 'x').minRating, 4.5, reason: 'cambiar otra cosa no la pierde');
      expect(f.copyWith(clearSpecialty: true).specialty, isNull);
      expect(f.copyWith(clearMinRating: true).minRating, isNull);
      expect(const CatalogQuery(minRating: 4).isEmpty, isFalse);
    });

    test('los idiomas: por código o por nombre, se leen igual', () {
      expect(languageCode('español'), 'es');
      expect(languageCode('Inglés'), 'en');
      expect(languageCode('en'), 'en');
      expect(languagesLine(['es']), 'Español');
      expect(languagesLine(['español', 'en']), 'Español e inglés');
      expect(languagesLine(['es', 'qu', 'pt']), 'Español, quechua y portugués');
      expect(languagesLine(['es', 'español']), 'Español', reason: 'sin repetir');
      expect(languagesLine([]), '');
    });
  });

  testWidgets('filtrar por especialidad y por puntuación (los sin reseñas quedan fuera)', (tester) async {
    await pumpApp(tester, directApi(), withServices: demo4);
    await go(tester, '/profesionales', push: false);
    expect(find.text('5 profesionales'), findsOneWidget);

    await tap(tester, find.byKey(const Key('filter-specialty')));
    expect(find.text('¿Con qué te ayuda?'), findsOneWidget);
    await tap(tester, find.text('Fuerza').last);
    expect(find.text('1 profesional'), findsOneWidget);
    expect(find.text('Diego Ramos'), findsOneWidget);
    // Tocarla otra vez la quita.
    await tap(tester, find.byKey(const Key('filter-specialty')));
    await tap(tester, find.text('Fuerza').last);
    expect(find.text('5 profesionales'), findsOneWidget);

    await tap(tester, find.byKey(const Key('filter-rating')));
    expect(find.textContaining('los nuevos no aparecen'), findsOneWidget);
    await tap(tester, find.text('4,5 o más'));
    expect(find.text('4 profesionales'), findsOneWidget);
    expect(find.text('Martín Salas'), findsNothing, reason: 'aún no tiene reseñas');
    expect(find.descendant(of: find.byKey(const Key('filter-rating')), matching: find.text('4,5 o más')), findsOneWidget);
  });

  testWidgets('el perfil dice en qué idiomas atiende', (tester) async {
    await pumpApp(tester, directApi(), withServices: demo4);
    await go(tester, '/profesional/karla');
    expect(find.text('Habla español'), findsOneWidget);
  });

  testWidgets('reportar una reseña: motivo, nota y enviar; sin motivo no se envía', (tester) async {
    final spy = _SpyCatalog();
    await pumpApp(tester, directApi(), withServices: _with(spy));
    await go(tester, '/profesional/karla');
    await tap(tester, find.byKey(const Key('review-report-rv1')));
    expect(find.text('Reportar la reseña de Lucía F.'), findsOneWidget);
    await tap(tester, find.byKey(const Key('report-send')));
    expect(spy.reports, isEmpty, reason: 'sin motivo, el botón no hace nada');
    await tap(tester, find.text('Parece falsa'));
    await tester.enterText(find.byKey(const Key('report-note')), '  No es clienta suya  ');
    await tap(tester, find.byKey(const Key('report-send')));
    expect(spy.reports, [('rv1', 'falsa', 'No es clienta suya')]);
    expect(find.text('Gracias. La revisamos.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 4)); // el aviso se va solo
  });

  testWidgets('el profesional elige sus idiomas en su perfil público y puede reportar una reseña suya', (tester) async {
    final spy = _SpyCatalog(me: 'karla');
    await pumpApp(tester, proApi(), withServices: _with(spy));
    await go(tester, '/pro/perfil-publico');
    final langs = find.byKey(const Key('pp-languages'));
    await scrollTo(tester, langs, const Key('public-profile'));
    await tap(tester, find.descendant(of: langs, matching: find.text('Español')));
    expect(spy.saved, isNull);
    await tap(tester, find.descendant(of: langs, matching: find.text('Inglés')));
    await tap(tester, find.descendant(of: langs, matching: find.text('Quechua')));
    // Hasta 5, como la API: el sexto no entra.
    for (final l in ['Aimara', 'Portugués', 'Francés']) {
      await tap(tester, find.descendant(of: langs, matching: find.text(l)));
    }
    expect(find.text('Hasta 5 idiomas: quita uno para sumar otro.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 4)); // que se vaya el aviso antes de seguir tocando
    await tap(tester, find.descendant(of: langs, matching: find.text('Aimara')));
    await tap(tester, find.descendant(of: langs, matching: find.text('Portugués')));
    await tester.pump(const Duration(seconds: 4));
    await scrollTo(tester, find.byKey(const Key('pp-save')), const Key('public-profile'));
    await tap(tester, find.byKey(const Key('pp-save')));
    // El español no se quita (es el último que queda hasta sumar otro) y se guardan por código.
    expect(spy.saved?.languages, ['es', 'en', 'qu']);
    await tester.pump(const Duration(seconds: 4)); // que se vaya el aviso de guardado

    await scrollTo(tester, find.byKey(const Key('review-report-rv1')), const Key('public-profile'));
    await tap(tester, find.byKey(const Key('review-report-rv1')));
    await tap(tester, find.text('Es ofensiva'));
    await tap(tester, find.byKey(const Key('report-send')));
    expect(spy.reports.single.$2, 'ofensiva');
    await tester.pump(const Duration(seconds: 4));
  });

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    testWidgets('filtros, perfil y reportar sin desbordes y tocables para TalkBack ($name)', (tester) async {
      final sem = tester.ensureSemantics();
      await pumpApp(tester, directApi(), withServices: demo4, size: size, textScale: scale);
      await go(tester, '/profesionales', push: false);
      await tap(tester, find.byKey(const Key('filter-rating')));
      expectButtonsActionable(tester, 'puntuación');
      await tap(tester, find.text('4,5 o más'));
      await tap(tester, find.byKey(const Key('filter-specialty')));
      expectButtonsActionable(tester, 'especialidad');
      await tap(tester, find.text('Rodilla y espalda').last);
      expectButtonsActionable(tester, 'catálogo con filtros');
      await go(tester, '/profesional/karla');
      expectButtonsActionable(tester, 'perfil');
      await tap(tester, find.byKey(const Key('review-report-rv1')));
      expectButtonsActionable(tester, 'reportar');
      sem.dispose();
    });
  }
}
