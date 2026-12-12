import 'dart:convert';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/models/training.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/pro/proposals.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';

/// Fase 3 (docs/API-IA.md §6 y §7) con respuestas grabadas de la API real: el pedido de Sofía
/// «Hoy entreno en casa, no tengo máquinas, solo mancuernas de 6 kg».
Object? _raw(String name) => jsonDecode(File('test/fixtures/ai/$name.json').readAsStringSync());
Json _fx(String name) => asJson(_raw(name));

void main() {
  setUpAll(() => initializeDateFormatting('es_PE'));

  group('Inicio desde la bandeja', () {
    test('propuesta del pedido: tipo, lo que pidió, cambios, solo por hoy', () {
      final home = withClock(Clock.fixed(DateTime.parse('2026-12-11T13:50:40-05:00')), () => homeFromInbox(_fx('inbox')));
      expect(home.firstName, 'Karla');
      expect(home.summary, contains('1 propuesta por aprobar'));
      expect(home.proposalsTotal, 1);
      final p = home.proposals.single;
      expect(p.kind, 'Pedido de cambio');
      expect(p.clientName, 'Sofía Rojas');
      expect(p.priority, ProposalPriority.clientWaiting);
      expect(p.request, startsWith('Hoy entreno en casa'));
      expect(p.date, DateTime(2026, 12, 11));
      expect(p.scope, 'Día C · Cuerpo completo C');
      expect(p.changes, hasLength(5));
      expect(p.changes.first.before!.name, 'Prensa de piernas');
      expect(p.changes.first.after!.name, 'Sentadilla libre');
      expect(p.changes.first.after!.amount, '3 × 10–15');
      expect(p.changes.last.after, isNull, reason: 'las dominadas asistidas se quitan');
      expect(p.before, 'Prensa de piernas\n3 × 10–15');
      expect(p.after, 'Sentadilla libre\n3 × 10–15\ny 4 cambios más');
      expect(p.age, 'hace 7 min');
      expect(p.evidence.single.kind, EvidenceKind.quote);
      expect(p.pending, isTrue);
      expect(p.blocked, isFalse);
    });

    test('check-in por revisar va como idea a su ficha; lo demás, una fila por cliente con lo más serio', () {
      final home = homeFromInbox(_fx('inbox'));
      expect(home.summary, startsWith('Hoy entrena 1 de tus 4 clientes'));
      final checkins = home.ideas.where((i) => i.checkin).toList();
      expect(checkins.map((i) => i.text), ['Lucía envió su check-in', 'Sofía envió su check-in']);
      expect(checkins.first.name, 'Lucía Fernández', reason: 'el avatar lleva sus dos iniciales');
      expect(home.attention.map((a) => a.name).toSet(), hasLength(home.attention.length), reason: 'sin repetir clientes');
      final ana = home.attention.firstWhere((a) => a.name == 'Ana Paredes');
      expect(ana.reason, 'No registra comidas hace 3 días');
      expect(ana.more, 1);
    });

    test('una alarma no se aprueba y la evidencia de series marca cada fecha', () {
      final p = proposalFromJson({
        'id': 'r',
        'client': {'id': 'c', 'name': 'Lucía Fernández'},
        'kind': 'routine_adjust',
        'status': 'blocked_risk',
        'priority': 'risk',
        'title': 'Revisar a Lucía',
        'reason': 'Habló de dolor de pecho.',
        'plan': {'kind': 'routine', 'name': 'Torso / Pierna 4 días', 'scope': {}},
        'changes': [],
        'appliesTo': {'kind': 'permanent'},
        'evidence': [
          {
            'type': 'sets_incomplete',
            'exercise': {'id': 'e', 'name': 'Sentadilla con barra'},
            'dayName': 'Pierna 1',
            'sessions': [
              {'date': '2026-11-30', 'done': 2, 'planned': 4},
              {'date': '2026-12-07', 'done': 4, 'planned': 4},
            ],
          },
        ],
      });
      expect(p.blocked, isTrue);
      expect(p.pending, isTrue);
      expect(p.priority, ProposalPriority.risk);
      final e = p.evidence.single;
      expect(e.text, 'Hizo 6 de 8 series de sentadilla con barra en las 2 últimas sesiones de Pierna 1');
      expect(e.chips.map((c) => (c.label, c.ok)), [('30 nov', false), ('7 dic', true)]);
    });
  });

  group('Cambio solo por hoy (cliente)', () {
    test('el plan trae las filas del cambio para hoy; mañana ya no aplica', () {
      final j = _fx('plan-override');
      withClock(Clock.fixed(DateTime(2026, 12, 11, 15)), () {
        final plan = Plan.fromJson(j);
        expect(plan.override?.label, 'Con mancuernas · Día C · Cuerpo completo C');
        final day = plan.nextDay!;
        expect(day.id, plan.today!.routineDayId);
        expect(day.name, 'Día C · Cuerpo completo C');
        expect(day.exercises.first.id, startsWith('ovr_'));
        expect(day.exercises.first.exercise.name, 'Sentadilla libre');
        expect(day.exercises.first.restSeconds, 60);
        expect(plan.dayFor(day.id)!.exercises.first.id, startsWith('ovr_'));
        // Se guarda en el teléfono y vuelve igual.
        expect(Plan.fromJson(plan.toJson()).override?.rows?.first.exercise.name, 'Sentadilla libre');
      });
      withClock(Clock.fixed(DateTime(2026, 12, 12, 8)), () {
        final plan = Plan.fromJson(j);
        expect(plan.override, isNull);
        expect(plan.nextDay!.exercises.first.id, isNot(startsWith('ovr_')));
      });
    });

    test('pedido decidido: quién y cuánto suele tardar', () {
      final r = ChangeRequest.fromJson((_raw('change-requests')! as List).first as Json);
      expect(r.status, 'approved');
      expect(r.open, isFalse);
      expect(r.professionalFirst, 'Karla');
      expect(r.typicalMinutes, 9);
      expect(r.decidedBy, 'Karla Mendoza');
    });
  });

  group('Hoy con un pedido de cambio', () {
    Map<String, dynamic> request(String status, {String? note}) => {
      'id': 'cr1',
      'kind': 'equipment',
      'text': 'Hoy entreno en casa, no tengo barra.',
      'date': dayKey(DateTime.now()),
      'status': status,
      'professional': {'id': 'k', 'name': 'Karla Mendoza', 'typicalResponseMinutes': 60},
      'decision': status == 'waiting' ? null : {'by': {'id': 'k', 'name': 'Karla Mendoza'}, 'note': note, 'at': '2026-12-11T10:30:00-05:00'},
      'createdAt': DateTime.now().toIso8601String(),
    };

    testWidgets('pedir un cambio: elige qué pasa, cuéntale y se envía a su entrenador', (tester) async {
      final api = demoApi();
      var sent = false;
      api
        ..on('GET', '/api/me/change-requests', (_) => sent ? [request('waiting')] : [])
        ..on('POST', '/api/me/change-requests', (r) {
          sent = true;
          return request('waiting');
        });
      await pumpApp(tester, api);
      await scrollTo(tester, find.byKey(const Key('ask-change')), const Key('today-list'));
      await tapIn(tester, find.byKey(const Key('ask-change')));
      await settle(tester);
      expect(find.text('¿Qué cambiamos hoy?'), findsOneWidget);
      await tapIn(tester, find.byKey(const Key('change-time')));
      await reveal(tester, find.byKey(const Key('change-text')));
      await tester.enterText(find.byKey(const Key('change-text')), 'Hoy solo tengo 30 minutos');
      await tester.pump();
      await tapIn(tester, find.byKey(const Key('change-send')));
      await settle(tester);
      expect(api.calls('POST', '/api/me/change-requests').single.json, {'kind': 'time', 'text': 'Hoy solo tengo 30 minutos'});
      expect(find.byKey(const Key('change-waiting')), findsOneWidget);
      expect(find.text('Esperando a Karla'), findsOneWidget);
      expect(find.byKey(const Key('workout-card')), findsNothing, reason: 'mientras espera no ve la alternativa');
    });

    testWidgets('esperando: cancelar vuelve a su entrenamiento', (tester) async {
      final api = demoApi();
      var canceled = false;
      api
        ..on('GET', '/api/me/change-requests', (_) => [request(canceled ? 'canceled' : 'waiting')])
        ..on('POST', '/api/me/change-requests/cr1/cancel', (_) {
          canceled = true;
          return request('canceled');
        });
      await pumpApp(tester, api);
      expect(find.textContaining('suele responder en 1 h'), findsOneWidget);
      await scrollTo(tester, find.byKey(const Key('change-cancel')), const Key('today-list'));
      await tester.tap(find.byKey(const Key('change-cancel')));
      await settle(tester);
      expect(find.byKey(const Key('change-waiting')), findsNothing);
      expect(find.byKey(const Key('workout-card')), findsOneWidget);
    });

    testWidgets('aprobado: su nota arriba y la tarjeta con el cambio solo por hoy', (tester) async {
      final api = demoApi();
      final plan = Map<String, dynamic>.from(fixture('plan') as Map);
      final routine = plan['routine'] as Map;
      final day = ((routine['days'] as List).first as Map)['id'];
      final rows = ((_fx('plan-override')['today'] as Map)['override'] as Map)['rows'];
      plan['today'] = {
        'date': dayKey(DateTime.now()),
        'routineDayId': day,
        'override': {'label': 'Con mancuernas · Torso 1', 'rows': rows},
      };
      api
        ..on('GET', '/api/me/plan', (_) => plan)
        ..on('GET', '/api/me/change-requests', (_) => [request('approved', note: 'Dale con todo, Lucía.')]);
      await pumpApp(tester, api);
      expect(find.text('Karla aprobó tu cambio'), findsOneWidget);
      expect(find.text('«Dale con todo, Lucía.»'), findsOneWidget);
      expect(find.text('HOY TOCA · SOLO HOY'), findsOneWidget);
      expect(find.textContaining('Con mancuernas ·'), findsOneWidget, reason: 'lo que el cambio agrega al día');
      expect(find.text('Sentadilla libre'), findsOneWidget);
      expect(find.byKey(const Key('ask-change')), findsNothing, reason: 'ya pidió uno hoy');
    });
  });
}
