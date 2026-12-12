import 'package:easygym/app.dart';
import 'package:easygym/ui/catalog/catalog_common.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/phase4.dart';

/// El pulido: las pantallas de la fase 4 a 360 dp con la letra del sistema al 130 % y a 412 dp.
/// Un desborde (texto cortado, una fila que no entra) hace fallar la prueba por sí solo.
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

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    group(name, () {
      testWidgets('directo: barra inferior, Hoy, catálogo, perfil y contratar sin desbordes', (tester) async {
        final sem = tester.ensureSemantics();
        await pumpApp(tester, directApi(), withServices: demo4, size: size, textScale: scale);
        expectButtonsActionable(tester, 'Hoy');
        // La barra: cinco destinos con etiquetas cortas que entran.
        for (final t in ['Hoy', 'Entreno', 'Comer', 'Buscar', 'Coach IA']) {
          expect(find.text(t), findsOneWidget);
        }
        expect(find.byKey(const Key('app-logo')), findsOneWidget, reason: 'por su cuenta: la marca, no un selector con su nombre');

        await go(tester, '/profesionales', push: false);
        expect(find.byType(ProCardTile), findsWidgets);
        expectButtonsActionable(tester, 'catálogo');
        // La cabecera queda fija al bajar.
        await tester.drag(find.byKey(const Key('catalog')), const Offset(0, -400));
        await settle(tester);
        expect(find.byKey(const Key('catalog-search')).hitTestable(), findsOneWidget);

        await go(tester, '/profesional/karla');
        expectButtonsActionable(tester, 'perfil');
        await tap(tester, find.byKey(const Key('profile-hire')));
        expectButtonsActionable(tester, 'contratar');
        // La hoja tiene su margen: el título no toca el borde.
        expect(tester.getRect(find.text('Contratar a Karla').last).left, greaterThanOrEqualTo(20));
        sem.dispose();
      });

      testWidgets('profesional: solicitud, perfil público y Mi plan sin desbordes', (tester) async {
        final sem = tester.ensureSemantics();
        await pumpApp(tester, proApi(), withServices: demo4, size: size, textScale: scale);
        expectButtonsActionable(tester, 'inicio del profesional');
        await go(tester, '/pro/solicitud/hr-andrea');
        expect(find.byKey(const Key('request-accept')), findsOneWidget);
        expectButtonsActionable(tester, 'solicitud');
        await go(tester, '/pro/perfil-publico');
        expect(find.byKey(const Key('pp-headline')), findsOneWidget);
        await go(tester, '/pro/plan');
        expect(find.byKey(const Key('my-plan')), findsOneWidget);
        expectButtonsActionable(tester, 'Mi plan');
        sem.dispose();
      });
    });
  }
}
