// El usuario directo edita a mano su rutina: la mesa de trabajo del profesional con las respuestas reales de
// `test/fixtures/api/pro/edicion/` (grabadas en cadena contra la API local), y las rutas propias del directo
// (`/api/me/plan/edit`): abrir, guardar sin aprobación de nadie y descartar.

import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:easygym/ui/fx/kit.dart' show BrandButton;

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

Object? ed(String name) => jsonDecode(File('test/fixtures/api/pro/edicion/$name.json').readAsStringSync());
final ids = (ed('ids')! as Map).cast<String, String>();
final draft = ids['draftId']!, row0 = ids['row0']!;
final v1 = (ed('thread')! as Map)['version'] as Map<String, dynamic>;

/// Andrea por su cuenta, con su edición abierta en la versión 1 y quitar la sentadilla dando la 2.
FakeApi selfApi() => directApi()
  ..on('POST', '/api/me/plan/edit', (_) => {'threadId': 't-self', 'draftId': draft, 'version': v1})
  ..on('DELETE', '/api/ai/drafts/$draft/rows/$row0', (_) => ed('remove'))
  ..on('POST', '/api/me/plan/edit/t-self/discard', (_) => const FakeResponse(204));

Future<void> openEditor(WidgetTester tester, FakeApi api) async {
  await pumpApp(tester, api, withServices: demo4);
  await tester.tap(find.text('Entreno').last);
  await settle(tester);
  await tester.tap(find.byKey(const Key('edit-my-routine')));
  await settle(tester, 30);
}

void main() {
  testWidgets('Entreno → Editar: quita la sentadilla, ofrece deshacer y guarda sin aprobación', (tester) async {
    final api = selfApi()
      ..on('POST', '/api/me/plan/edit/t-self/apply', (_) => {'plan': (fixture('plan') as Map)['routine'], 'version': 2});
    await openEditor(tester, api);
    expect(find.text('Tu rutina'), findsOneWidget);
    expect(find.text('Tu plan no cambia hasta que guardes'), findsOneWidget);
    expect(find.textContaining('no ve los cambios'), findsNothing, reason: 'no hay a quién esperar');
    expect(find.byKey(const Key('edit-hint')), findsOneWidget);
    // Sin cambios no hay nada que guardar.
    expect(tester.widget<BrandButton>(find.byKey(const Key('plan-edit-save'))).onTap, isNull);

    await reveal(tester, find.byKey(Key('row-$row0')));
    await tester.drag(find.byKey(Key('row-$row0')), const Offset(-600, 0));
    await settle(tester, 30);
    expect(api.calls('DELETE', '/api/ai/drafts/$draft/rows/$row0').single.headers['If-Match'], '1');
    expect(find.byKey(const Key('undo-snack')), findsOneWidget);
    expect(find.byKey(Key('row-$row0')), findsNothing);

    await tester.tap(find.byKey(const Key('plan-edit-save')));
    await settle(tester, 30);
    final body = api.calls('POST', '/api/me/plan/edit/t-self/apply').single.json as Map;
    expect(body['version'], 2);
    expect((body['idempotencyKey'] as String).length, greaterThanOrEqualTo(8));
    expect(find.text('Listo: tu rutina quedó así'), findsOneWidget);
    expect(find.byKey(const Key('edit-my-routine')), findsOneWidget, reason: 'vuelve a Entreno');
    await tester.pump(const Duration(seconds: 7));
  });

  testWidgets('lo que le carga una lesión no se guarda: dice por qué y se puede deshacer', (tester) async {
    final warning = ((ed('warn-add')! as Map)['warnings'] as List).first;
    final api = selfApi()
      ..on(
        'POST',
        '/api/me/plan/edit/t-self/apply',
        (_) => FakeResponse(409, {
          'error': {
            'code': 'conflict',
            'message': (warning as Map)['message'],
            'details': {'reason': 'SAFETY_BLOCK', 'warnings': [warning]},
          },
        }),
      );
    await openEditor(tester, api);
    await reveal(tester, find.byKey(Key('row-$row0')));
    await tester.drag(find.byKey(Key('row-$row0')), const Offset(-600, 0));
    await settle(tester, 30);
    await tester.tap(find.byKey(const Key('plan-edit-save')));
    await settle(tester, 30);
    expect(find.byKey(const Key('plan-edit-error')), findsOneWidget);
    expect(find.textContaining('carga la rodilla'), findsWidgets);
    expect(find.byKey(const Key('edit-my-routine')), findsNothing, reason: 'sigue editando');
    await tester.pump(const Duration(seconds: 7));
  });

  testWidgets('salir con cambios pide confirmar y descartar deja el plan como estaba', (tester) async {
    final api = selfApi();
    await openEditor(tester, api);
    await reveal(tester, find.byKey(Key('row-$row0')));
    await tester.drag(find.byKey(Key('row-$row0')), const Offset(-600, 0));
    await settle(tester, 30);
    await tester.fling(find.byKey(const Key('plan-edit-list')), const Offset(0, 4000), 4000);
    await settle(tester);
    await tester.tap(find.byTooltip('Volver'));
    await settle(tester);
    expect(find.text('¿Descartar los cambios?'), findsOneWidget);
    await tester.tap(find.text('Descartar').last);
    await settle(tester, 30);
    expect(api.calls('POST', '/api/me/plan/edit/t-self/discard'), hasLength(1));
    expect(api.calls('POST', '/api/me/plan/edit/t-self/apply'), isEmpty);
    expect(find.byKey(const Key('edit-my-routine')), findsOneWidget);
    await tester.pump(const Duration(seconds: 7));
  });

  testWidgets('el cliente de un gym no ve «Editar» (su plan se lo pide a su profesional)', (tester) async {
    await pumpApp(tester, demoApi());
    await tester.tap(find.text('Entreno').last);
    await settle(tester);
    expect(find.byKey(const Key('edit-my-routine')), findsNothing);
    await tester.tap(find.text('Comer').last);
    await settle(tester);
    expect(find.byKey(const Key('edit-my-diet')), findsNothing);
  });
}
