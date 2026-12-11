import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/core/theme/app_theme.dart';
import 'package:easygym/models/org.dart';
import 'package:easygym/pro/ai_thread.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/pro/repository.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/hilo/hilo.dart';
import 'package:easygym/ui/pro/assign_screen.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'support/fake_api.dart';

/// Lo que la pantalla de asignar le pide a la IA, en orden.
class _Rec implements AiRepository {
  final calls = <String>[];
  ApiException? failApprove;

  @override
  Future<String> note(String threadId) async => 'Lucía, subí a 4 series tus aperturas.';

  @override
  Future<void> acceptWarning(String draftId, SafetyNote warning, {required String reason}) async =>
      calls.add('accept $draftId ${warning.code} ${warning.rowId} «$reason»');

  @override
  Future<AiMsg> approve(String threadId, {required int version, required DateTime start, required String note, required String key}) async {
    calls.add('approve $threadId v$version');
    if (failApprove case final e?) {
      failApprove = null;
      throw e;
    }
    return AiMsg(id: 'm1', author: AiAuthor.system, body: 'Asignado', parts: [AssignedPart(start)]);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError('${invocation.memberName}');
}

const _level = SafetyNote(code: 'LEVEL', message: 'Sentadilla con barra es de nivel intermedio.', overridable: true, rowId: 'r1');
const _allergen = SafetyNote(code: 'ALLERGEN', message: 'Tiene maní y es alérgica.', block: true, rowId: 'r2');

Future<_Rec> _pump(WidgetTester tester, List<SafetyNote> warnings, {bool adjust = true}) async {
  final ai = _Rec();
  final services = fakeServices(FakeApi());
  final draft = Draft(
    kind: DraftKind.routine,
    clientName: 'Lucía Fernández',
    versions: [
      DraftVersion(title: sofiaRoutine.title, sections: sofiaRoutine.sections, number: 2, warnings: warnings),
    ],
  );
  final router = GoRouter(
    routes: [
      GoRoute(path: '/', builder: (_, _) => const Scaffold(body: Text('hilo'))),
      GoRoute(
        path: '/a',
        builder: (_, _) => AssignScreen(
          args: AssignArgs(threadId: 't1', draft: draft, version: 2, adjust: adjust, draftId: 'd1'),
        ),
      ),
    ],
  );
  await tester.binding.setSurfaceSize(const Size(400, 1400));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    ProviderScope(
      overrides: [servicesProvider.overrideWithValue(Services(api: services.api, secure: services.secure, local: services.local, ai: ai))],
      child: MaterialApp.router(theme: buildTheme(Brand.rutinaClub), routerConfig: router),
    ),
  );
  router.push('/a');
  await tester.pumpAndSettle();
  return ai;
}

Future<void> _swipe(WidgetTester tester) async {
  await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(500, 0));
  await tester.pumpAndSettle();
}

void main() {
  setUpAll(() => initializeDateFormatting('es_PE'));

  testWidgets('un ajuste con una advertencia: sin motivo no se aprueba; con motivo se registra y se aprueba', (tester) async {
    final ai = await _pump(tester, const [_level]);
    expect(find.text('Aprobar ajuste para Lucía'), findsOneWidget);
    expect(find.text('Desde hoy'), findsOneWidget, reason: 'un ajuste vale desde hoy');
    expect(find.text('Le llegará un aviso al aprobarlo.'), findsOneWidget);

    await _swipe(tester);
    expect(ai.calls, isEmpty, reason: 'falta el motivo');

    await tester.enterText(find.byKey(const Key('assign-reason')), 'Ya domina la técnica');
    await tester.pump();
    await _swipe(tester);
    expect(ai.calls, ['accept d1 LEVEL r1 «Ya domina la técnica»', 'approve t1 v2']);
    expect(find.text('hilo'), findsOneWidget, reason: 'vuelve al hilo');
  });

  testWidgets('un bloqueo no se puede pasar: no hay motivo que valga', (tester) async {
    final ai = await _pump(tester, const [_allergen, _level]);
    expect(find.text('NO SE PUEDE ASIGNAR ASÍ'), findsOneWidget);
    expect(find.byKey(const Key('assign-reason')), findsNothing);
    await _swipe(tester);
    expect(ai.calls, isEmpty);
  });

  testWidgets('si aprobar falla, el deslizador vuelve y se puede reintentar', (tester) async {
    final ai = await _pump(tester, const []);
    ai.failApprove = const ApiException('conflict', 'Hay advertencias sin aceptar.', status: 409, reason: 'NEEDS_OVERRIDE', details: {
      'warnings': [
        {'code': 'LEVEL', 'severity': 'warn', 'overridable': true, 'message': 'Hip thrust con barra es de nivel intermedio.', 'rowId': 'r9'},
      ],
    });
    await _swipe(tester);
    expect(ai.calls, ['approve t1 v2']);
    expect(find.text('Hip thrust con barra es de nivel intermedio.'), findsOneWidget, reason: 'la advertencia nueva');
    expect(find.byType(CircularProgressIndicator), findsNothing, reason: 'el deslizador no queda trabado');

    await tester.enterText(find.byKey(const Key('assign-reason')), 'Lo hace bien con poco peso');
    await tester.pump();
    await _swipe(tester);
    expect(ai.calls.skip(1), ['accept d1 LEVEL r9 «Lo hace bien con poco peso»', 'approve t1 v2']);
  });

  testWidgets('el deslizador apagado no confirma', (tester) async {
    var done = 0;
    await tester.pumpWidget(MaterialApp(
      theme: buildTheme(Brand.rutinaClub),
      home: Scaffold(body: SwipeToConfirm(label: 'Desliza', enabled: false, onConfirm: () => done++)),
    ));
    await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(500, 0));
    await tester.pumpAndSettle();
    expect(done, 0);
  });
}
