import 'package:easygym/app.dart';
import 'package:easygym/ui/catalog/catalog_common.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/phase4.dart';

/// Medidas con las fuentes reales (Ahem, la de las pruebas, es más ancha y no dice cuánto entra
/// en un teléfono). Aparte de pulido_test, que con Ahem es más estricto para los desbordes.
void main() {
  setUpAll(() async {
    await initFormats();
    await loadAppFonts();
  });

  testWidgets('a 412 dp entran tres profesionales por pantalla', (tester) async {
    await pumpApp(tester, directApi(), withServices: demo4, size: const Size(412, 915), textScale: 1);
    ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider).go('/profesionales');
    await settle(tester);
    final screen = tester.getRect(find.byType(EasyGymApp));
    final visible = find.byType(ProCardTile).evaluate().where((e) {
      final r = tester.getRect(find.byWidget(e.widget));
      return r.bottom <= screen.bottom - 100; // sobre la barra inferior
    });
    expect(visible.length, greaterThanOrEqualTo(3));
  });
}
