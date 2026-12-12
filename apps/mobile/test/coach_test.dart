import 'dart:convert';

import 'package:easygym/app.dart';
import 'package:easygym/models/json.dart' show dayKey;
import 'package:easygym/ui/direct/coach_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// El SSE del entrenador IA tal como lo manda la API (`/api/me/coach/stream`). Con un `retry` largo
/// para que la prueba no vuelva a conectarse y repita lo mismo.
FakeRaw _stream(List<(String, Map<String, Object?>)> events) => FakeRaw([
  'retry: 600000\nevent: ready\ndata: ${jsonEncode({'threadId': 'coach', 'activeRunId': null})}\n\n',
  for (final (event, data) in events) 'event: $event\ndata: ${jsonEncode(data)}\n\n',
].join());

Map<String, Object?> _aiMsg(String id, String body, {List<Map<String, Object?>> parts = const [], String? runId}) => {
  'id': id,
  'author': {'kind': 'ai'},
  'body': body,
  'parts': parts,
  'status': 'done',
  'runId': ?runId,
};

/// Andrea, directa, con su entrenador IA en la API: sin mensajes y con la prueba en curso.
FakeApi _coachApi({String subscription = 'trial', FakeRaw? stream}) => directApi()
  ..on('GET', '/api/me/coach', (_) => {'adjustments': <Object>[], 'declined': <Object>[]})
  ..on('GET', '/api/me/coach/messages', (_) => <Object>[])
  ..on('GET', '/api/me/coach/stream', (_) => stream ?? _stream(const []))
  ..on('GET', '/api/me/subscription', (_) => {'status': subscription, 'trialEndsAt': '2026-12-01T23:59:00-05:00'});

String _path(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp)))
    .read(routerProvider)
    .routerDelegate
    .currentConfiguration
    .uri
    .path;

Future<void> _openCoach(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('tab-/entrenador')));
  await settle(tester, 8);
}

void main() {
  setUpAll(initFormats);

  group('entrenador IA del directo', () {
    testWidgets('prueba vencida: se ve todo, no se conversa y el botón es «Seguir con mi entrenador IA», sin montos', (
      tester,
    ) async {
      final api = _coachApi(subscription: 'lapsed')
        ..on('GET', '/api/me/coach/messages', (_) => [_aiMsg('m1', 'Tu plan de esta semana tiene 3 días en casa.')]);
      await pumpApp(tester, api);
      await _openCoach(tester);
      expect(find.text('Tu plan de esta semana tiene 3 días en casa.'), findsOneWidget, reason: 'lo conversado sigue');
      expect(find.byKey(const Key('coach-lapsed')), findsOneWidget);
      expect(find.text('Seguir con mi entrenador IA'), findsOneWidget);
      expect(find.textContaining('Tu plan sigue aquí y puedes seguir entrenándolo'), findsOneWidget);
      expect(find.byKey(const Key('composer')), findsNothing, reason: 'sin chat nuevo');
      expect(find.textContaining('S/'), findsNothing);
    });

    testWidgets('si la prueba vence mientras conversa, el 409 lo pone en pausa en vez de un error', (tester) async {
      const lapsed =
          'Tu prueba terminó. Tu plan sigue aquí y puedes seguir entrenándolo; para que vuelva a conversar contigo y a ajustarlo, sigue con tu entrenador IA.';
      final api = _coachApi()
        ..on(
          'POST',
          '/api/me/coach/messages',
          (_) => const FakeResponse(409, {
            'error': {'code': 'conflict', 'message': lapsed, 'details': {'reason': 'SUBSCRIPTION_LAPSED'}},
          }),
        );
      await pumpApp(tester, api);
      await _openCoach(tester);
      await tester.enterText(find.byKey(const Key('composer')), 'Hoy solo tengo 20 minutos');
      await tester.pump();
      await tester.tap(find.byKey(const Key('composer-action')));
      await settle(tester, 8);
      expect(find.byKey(const Key('coach-lapsed')), findsOneWidget);
      expect(find.text(lapsed), findsOneWidget);
      expect(find.byKey(const Key('composer')), findsNothing);
    });

    testWidgets('el plan se arma en vivo; si se corta, dice qué quedó y deja reintentar', (tester) async {
      final api = _coachApi(
        stream: _stream([
          ('run', {'runId': 'r1', 'status': 'running', 'purpose': 'generate'}),
          ('step', {'runId': 'r1', 'key': 'split', 'label': 'Rutina de 3 días en casa', 'detail': 'Unos 40 minutos por sesión', 'status': 'done'}),
          ('run', {'runId': 'r1', 'status': 'failed', 'purpose': 'generate'}),
        ]),
      )..on('POST', '/api/me/coach/plan', (_) => const FakeResponse(202, {'threadId': 'coach', 'runId': 'r2'}));
      await pumpApp(tester, api);
      await _openCoach(tester);
      expect(find.byKey(const Key('coach-plan-failed')), findsOneWidget);
      expect(find.text('Rutina de 3 días en casa'), findsOneWidget, reason: 'lo que alcanzó a quedar');
      expect(find.textContaining('Lo que quedó listo ya está en tu plan'), findsOneWidget);
      expect(find.text('Tu entrenador no pudo responder. Vuelve a intentarlo.'), findsNothing, reason: 'no un error genérico');
      await tester.ensureVisible(find.byKey(const Key('coach-plan-retry')));
      await tester.tap(find.byKey(const Key('coach-plan-retry')));
      await settle(tester, 6);
      expect(api.calls('POST', '/api/me/coach/plan'), hasLength(1));
    });

    testWidgets('plan listo: sus pasos con check y a dónde ir a ver la rutina y la dieta', (tester) async {
      final api = _coachApi(
        stream: _stream([
          ('run', {'runId': 'r1', 'status': 'running', 'purpose': 'generate'}),
          (
            'message',
            _aiMsg(
              'm1',
              'Listo, Andrea: ya tienes tu rutina y tu dieta en Mi plan.',
              runId: 'r1',
              parts: [
                {
                  'type': 'steps',
                  'steps': [
                    {'key': 'split', 'label': 'Rutina de 3 días en casa', 'detail': 'Unos 40 minutos por sesión', 'status': 'done'},
                    {'key': 'energy', 'label': 'Dieta de unas 1650 kcal', 'detail': '4 comidas al día', 'status': 'done'},
                  ],
                },
                {'type': 'assigned', 'plan': {'kind': 'routine', 'id': 'p1', 'name': 'Rutina en casa · 3 días'}, 'startDate': '2026-12-12'},
                {'type': 'assigned', 'plan': {'kind': 'diet', 'id': 'p2', 'name': 'Dieta de casa'}, 'startDate': '2026-12-12'},
              ],
            ),
          ),
          ('run', {'runId': 'r1', 'status': 'done', 'purpose': 'generate'}),
        ]),
      );
      await pumpApp(tester, api);
      await _openCoach(tester);
      expect(find.byKey(const Key('coach-plan-progress')), findsNothing, reason: 'terminó');
      expect(find.byKey(const Key('coach-plan-ready')), findsOneWidget);
      expect(find.text('Dieta de unas 1650 kcal'), findsOneWidget);
      expect(find.text('Rutina en casa · 3 días'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const Key('coach-plan-open-routine')));
      await tester.tap(find.byKey(const Key('coach-plan-open-routine')));
      await settle(tester, 6);
      expect(_path(tester), '/entreno');
    });

    testWidgets('a medias (#67): la rutina lista, la dieta en gris y «Reintentar la dieta» arma solo lo que falta', (tester) async {
      final api = _coachApi(
        stream: _stream([
          ('run', {'runId': 'r1', 'status': 'running', 'purpose': 'generate'}),
          (
            'message',
            _aiMsg(
              'm1',
              'Listo, Andrea: ya tienes tu rutina en Mi plan. No pude armar tu dieta ahora; reinténtalo en un momento.',
              runId: 'r1',
              parts: [
                {
                  'type': 'steps',
                  'steps': [
                    {'key': 'split', 'label': 'Rutina de 3 días en casa', 'detail': 'Unos 40 minutos por sesión', 'status': 'done'},
                    {'key': 'energy', 'label': 'Dieta', 'detail': 'No se pudo armar ahora', 'status': 'skipped'},
                  ],
                },
                {'type': 'assigned', 'plan': {'kind': 'routine', 'id': 'p1', 'name': 'Rutina en casa · 3 días'}, 'startDate': '2026-12-12'},
                {
                  'type': 'actions',
                  'items': [
                    {'label': 'Reintentar la dieta', 'action': 'retry_plan'},
                  ],
                },
              ],
            ),
          ),
          ('run', {'runId': 'r1', 'status': 'done', 'purpose': 'generate'}),
        ]),
      )..on('POST', '/api/me/coach/plan', (_) => const FakeResponse(202, {'threadId': 'coach', 'runId': 'r2'}));
      await pumpApp(tester, api);
      await _openCoach(tester);
      expect(find.text('No se pudo armar ahora'), findsOneWidget);
      expect(find.byIcon(Icons.remove_circle_outline_rounded), findsOneWidget, reason: 'lo que no se hizo, sin check');
      expect(find.byKey(const Key('coach-plan-open-routine')), findsOneWidget);
      expect(find.byKey(const Key('coach-plan-open-diet')), findsNothing);
      expect(find.text('Tu rutina está lista'), findsOneWidget, reason: 'no promete el plan entero');
      await tester.ensureVisible(find.byKey(const Key('coach-action-retry_plan')));
      await tester.tap(find.byKey(const Key('coach-action-retry_plan')));
      await settle(tester, 6);
      expect(api.calls('POST', '/api/me/coach/plan'), hasLength(1));
      expect(api.calls('POST', '/api/me/coach/messages'), isEmpty, reason: 'no lo manda como mensaje');
    });

    testWidgets('mientras lo arma: «Armando tu plan» con los pasos que ya terminó', (tester) async {
      final api = _coachApi(
        stream: _stream([
          ('run', {'runId': 'r1', 'status': 'running', 'purpose': 'generate'}),
          ('step', {'runId': 'r1', 'key': 'split', 'label': 'Rutina de 3 días en casa', 'detail': 'Unos 40 minutos por sesión', 'status': 'done'}),
          ('step', {'runId': 'otra', 'key': 'x', 'label': 'Paso de otra corrida', 'status': 'done'}),
        ]),
      );
      await pumpApp(tester, api);
      await _openCoach(tester);
      expect(find.byKey(const Key('coach-plan-progress')), findsOneWidget);
      expect(find.text('ARMANDO TU PLAN'), findsOneWidget);
      expect(find.text('Rutina de 3 días en casa'), findsOneWidget);
      expect(find.text('Paso de otra corrida'), findsNothing);
      expect(find.text('Sigo con lo que falta…'), findsOneWidget);
    });

    testWidgets('un plan que terminó antes de abrir el chat recarga el plan (Hoy deja de ofrecer armarlo)', (tester) async {
      final api = _coachApi()
        ..on('GET', '/api/me/coach/messages', (_) => [
          _aiMsg('m1', 'Listo, Andrea: ya tienes tu rutina en Mi plan.', runId: 'r1', parts: [
            {'type': 'assigned', 'plan': {'kind': 'routine', 'id': 'p1', 'name': 'Rutina en casa · 3 días'}, 'startDate': '2026-12-12'},
          ]),
        ]);
      await pumpApp(tester, api);
      final before = api.calls('GET', '/api/me/plan').length;
      await _openCoach(tester);
      expect(find.byKey(const Key('coach-plan-ready')), findsOneWidget);
      expect(api.calls('GET', '/api/me/plan').length, greaterThan(before));
    });

    testWidgets('un plan que termina entre cargar los mensajes y conectarse igual aparece', (tester) async {
      var loads = 0;
      final api = _coachApi()
        ..on('GET', '/api/me/coach/messages', (_) => loads++ == 0
            ? <Object>[]
            : [
                _aiMsg('m1', 'Listo, Andrea: ya tienes tu rutina en Mi plan.', runId: 'r1', parts: [
                  {'type': 'assigned', 'plan': {'kind': 'routine', 'id': 'p1', 'name': 'Rutina en casa · 3 días'}, 'startDate': '2026-12-12'},
                ]),
              ]);
      await pumpApp(tester, api);
      await _openCoach(tester);
      expect(find.byKey(const Key('coach-plan-ready')), findsOneWidget);
      expect(find.text('Tu rutina está lista'), findsOneWidget);
    });

    testWidgets('si «Reintentar la dieta» no arranca, el botón vuelve', (tester) async {
      final api = _coachApi()
        ..on('GET', '/api/me/coach/messages', (_) => [
          _aiMsg('m1', 'No pude armar tu dieta ahora; reinténtalo en un momento.', parts: [
            {
              'type': 'actions',
              'items': [
                {'label': 'Reintentar la dieta', 'action': 'retry_plan'},
              ],
            },
          ]),
        ])
        ..on(
          'POST',
          '/api/me/coach/plan',
          (_) => const FakeResponse(409, {
            'error': {'code': 'conflict', 'message': 'Por hoy ya armé bastante. Mañana seguimos.'},
          }),
        );
      await pumpApp(tester, api);
      await _openCoach(tester);
      await tester.tap(find.byKey(const Key('coach-action-retry_plan')));
      await settle(tester, 8);
      expect(api.calls('POST', '/api/me/coach/plan'), hasLength(1));
      expect(find.byKey(const Key('coach-action-retry_plan')), findsOneWidget, reason: 'se puede volver a intentar');
      await tester.pump(const Duration(seconds: 6)); // Que el aviso termine.
    });

    testWidgets('Comer: el directo sin dieta puede pedirla a su entrenador IA', (tester) async {
      final plan = fixture('plan') as Map<String, dynamic>..['diet'] = null;
      final api = _coachApi()
        ..on('GET', '/api/me/plan', (_) => plan)
        ..on('POST', '/api/me/coach/plan', (_) => const FakeResponse(202, {'threadId': 'coach', 'runId': 'r9'}));
      await pumpApp(tester, api);
      await tester.tap(find.byKey(const Key('tab-/comer')));
      await settle(tester, 8);
      expect(find.byKey(const Key('direct-no-diet')), findsOneWidget);
      await tester.ensureVisible(find.byKey(const Key('direct-make-diet')));
      await tester.tap(find.byKey(const Key('direct-make-diet')));
      await settle(tester, 8);
      expect(api.calls('POST', '/api/me/coach/plan'), hasLength(1));
      expect(find.byType(CoachScreen), findsOneWidget);
    });

    testWidgets('el circuito de solo hoy dice sus minutos en Entreno, no la suma de sus filas', (tester) async {
      final plan = fixture('plan') as Map<String, dynamic>;
      plan['today'] = {
        'date': dayKey(DateTime.now()),
        'routineDayId': plan['nextDayId'],
        'override': {
          'label': 'Hoy · circuito',
          'minutes': 20,
          'rounds': 3,
          'restBetweenRoundsS': 45,
          'rows': [
            {'id': 'c1', 'exerciseName': 'Sentadilla goblet', 'sets': 3, 'repsMin': 12, 'repsMax': 12},
            {'id': 'c2', 'exerciseName': 'Plancha', 'sets': 3, 'durationS': 30},
          ],
        },
      };
      await pumpApp(tester, _coachApi()..on('GET', '/api/me/plan', (_) => plan));
      await tester.tap(find.byKey(const Key('tab-/entreno')));
      await settle(tester, 8);
      expect(find.text('2 ejercicios · 20 min'), findsOneWidget);
    });

    testWidgets('«Armar mi plan» con el filtro de salud pendiente: lo explica con calma y no abre el chat', (tester) async {
      final api = _coachApi()
        ..on('GET', '/api/me/plan', (_) => {'routine': null, 'diet': null, 'streakDays': 0, 'week': <Object>[]})
        ..on(
          'POST',
          '/api/me/coach/plan',
          (_) => const FakeResponse(409, {
            'error': {
              'code': 'conflict',
              'message':
                  'Por lo que marcaste en el filtro de salud, antes de armar tu plan necesitas el visto bueno de un médico o entrenar con un profesional.',
              'details': {'reason': 'NEEDS_CLEARANCE'},
            },
          }),
        );
      await pumpApp(tester, api);
      await tester.ensureVisible(find.byKey(const Key('direct-make-plan')));
      await tester.tap(find.byKey(const Key('direct-make-plan')));
      await settle(tester, 8);
      expect(find.text('Antes, el visto bueno de un médico'), findsOneWidget);
      expect(find.textContaining('necesitas el visto bueno de un médico'), findsOneWidget);
      expect(_path(tester), '/hoy');
      expect(find.byType(CoachScreen), findsNothing);
    });
  });
}
