import 'package:dio/dio.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/core/format.dart';
import 'package:easygym/models/account.dart';
import 'package:easygym/models/diet.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/models/notification.dart';
import 'package:easygym/models/org.dart';
import 'package:easygym/models/profile.dart';
import 'package:easygym/models/tracking.dart';
import 'package:easygym/models/training.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/harness.dart' show initFormats;

/// Los modelos leen las respuestas reales de la API (docs/API.md), guardadas en test/fixtures/api.
void main() {
  group('sesiones: qué dispositivo es', () {
    setUpAll(initFormats);
    test('la app, navegadores y lo desconocido', () {
      SessionDevice d(String ua) => SessionDevice.parse(ua);
      expect([d('easyGym/1.2.0 (Android 14; Pixel 7)').name, d('easyGym/1.2.0 (Android 14; Pixel 7)').detail], ['Pixel 7', 'App en Android 14']);
      expect([d('RutinaClub/1.3.0 (Android 15; Pixel 8)').name, d('RutinaClub/1.3.0 (Android 15; Pixel 8)').detail], ['Pixel 8', 'App en Android 15']);
      expect(d('Dart/3.5 (dart:io)').name, 'App Rutina Club');
      final chrome = d('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36');
      expect([chrome.name, chrome.detail, chrome.kind], ['Chrome', 'Panel web en Windows', DeviceKind.computer]);
      expect(d('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0').name, 'Edge');
      final iphone = d('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1');
      expect([iphone.name, iphone.detail, iphone.kind], ['Safari', 'Panel web en iPhone', DeviceKind.phone]);
      expect(d('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0; rv:131.0) Gecko/20100101 Firefox/131.0').detail, 'Panel web en Mac');
      expect(d('').kind, DeviceKind.unknown);
    });

    test('hace cuánto', () {
      final now = DateTime(2026, 12, 8, 18, 0);
      expect(agoText(now.subtract(const Duration(seconds: 20)), now: now), 'ahora');
      expect(agoText(now.subtract(const Duration(minutes: 5)), now: now), 'hace 5 min');
      expect(agoText(now.subtract(const Duration(hours: 3)), now: now), 'hace 3 h');
      expect(agoText(DateTime(2026, 12, 7, 23), now: now), 'ayer');
      expect(agoText(DateTime(2026, 12, 4, 9), now: now), 'hace 4 días');
      expect(agoText(DateTime(2026, 11, 20), now: now), 'el 20 de nov');
    });
  });

  test('Me: usuario y organizaciones con marca', () {
    final me = Me.fromJson(asJson(fixture('me')));
    expect(me.user.email, 'lucia@demo.pe');
    expect(me.clientMemberships, hasLength(2));
    final gym = me.memberships.first;
    expect(gym.role, Role.client);
    expect(gym.org.brand.color, '#ff5a1f');
    expect(gym.org.initials, 'GT');
    final coach = me.memberships[1];
    expect(coach.org.brand.dark, isTrue);
    // Ida y vuelta (caché local).
    expect(Me.fromJson(me.toJson()).memberships[1].org.brand.appTheme, 'dark');
  });

  test('Plan: rutina, días ordenados, dieta y semana', () {
    final plan = Plan.fromJson(asJson(fixture('plan')));
    expect(plan.routine, isNotNull);
    expect(plan.routine!.days.length, greaterThan(1));
    expect(plan.nextDay, isNotNull);
    final re = plan.routine!.days.first.exercises.first;
    expect(re.exercise.instructions, isNotEmpty);
    expect(re.repsMin, lessThanOrEqualTo(re.repsMax));
    expect(plan.diet!.meals.first.name, 'Desayuno');
    expect(plan.diet!.meals.first.exchanges, isNotEmpty);
    expect(plan.week, hasLength(7));
    final again = Plan.fromJson(plan.toJson());
    expect(again.routine!.days.first.exercises.first.exercise.name, re.exercise.name);
    expect(again.diet!.kcalTarget, plan.diet!.kcalTarget);
  });

  test('Workout: series con la vez anterior', () {
    final w = Workout.fromJson(asJson((fixture('workouts') as List).first));
    expect(w.sets, isNotEmpty);
    expect(w.finishedAt, isNotNull);
    expect(w.sets.first.previous, isNotNull);
    expect(w.sets.first.toPut().keys, containsAll(['routineExerciseId', 'setNumber', 'weightKg', 'reps', 'done']));
  });

  test('FoodDay, Food y PhotoAnalysis', () {
    final day = FoodDay.fromJson(asJson(fixture('food_day')));
    expect(day.entries, isNotEmpty);
    expect(day.totals.kcal, greaterThan(0));
    expect(day.targets?.kcal, greaterThan(0));
    final foods = listOf(fixture('foods'), Food.fromJson);
    expect(foods.first.per100g.kcal, greaterThan(0));
    final m = foods.first.forGrams(200);
    expect(m.kcal, closeTo(foods.first.per100g.kcal * 2, 0.001));
    final a = PhotoAnalysis.fromJson(asJson(fixture('photo')));
    expect(a.simulated, isTrue);
    expect(a.candidates.first.confidence, greaterThan(a.candidates.last.confidence));
    expect(a.components.first.box!.right, greaterThan(a.components.first.box!.left));
    expect(a.portionOptions.map((o) => o.factor), contains(a.suggestedFactor));
  });

  test('Progreso, check-ins, mensajes y equipo', () {
    final p = Progress.fromJson(asJson(fixture('progress')));
    expect(p.weight, isNotEmpty);
    expect(p.measurements.first.values, contains('waistCm'));
    expect(p.records.first.exerciseName, isNotEmpty);
    final c = listOf(fixture('checkins'), Checkin.fromJson);
    expect(c.first.weightKg, isNotNull);
    final msgs = listOf(fixture('messages'), Message.fromJson);
    expect(msgs.first.authorRole, Role.trainer);
    final team = ClientTeam.fromJson(asJson(fixture('client')));
    expect(team.trainer?.phone, isNotNull);
    expect(team.withPhone, isNotEmpty);
    final h = ExerciseHistory.fromJson(asJson(fixture('history')));
    expect(h.record, isNotNull);
  });

  test('CheckinInput omite lo vacío', () {
    const input = CheckinInput(date: '2026-12-08', weightKg: 66, measurements: {'waistCm': 73});
    expect(input.toJson(), {'date': '2026-12-08', 'weightKg': 66.0, 'measurements': {'waistCm': 73.0}});
  });

  test('id de invitación desde enlace o código', () {
    expect(inviteRefFrom('http://localhost:3000/invitacion/abc-123'), const InviteRef.id('abc-123'));
    expect(inviteRefFrom('https://app.rutinaclub.com/invitacion/XYZ?x=1'), const InviteRef.id('XYZ'));
    expect(inviteRefFrom('rutinaclub://invitacion/r-1'), const InviteRef.id('r-1'));
    expect(inviteRefFrom('  abc123  '), const InviteRef.id('abc123'), reason: 'el 1 no está en los códigos');
    expect(inviteRefFrom('hola mundo'), isNull);
    expect(inviteRefFrom(''), isNull);
    // Por enlace (WhatsApp): /i/<código>.
    expect(inviteRefFrom('http://localhost:3000/i/nnKRwiEx'), const InviteRef.code('nnKRwiEx'));
    expect(inviteRefFrom('Entra aquí: https://rutinaclub.com/i/nnKRwiEx'), const InviteRef.code('nnKRwiEx'));
    expect(inviteRefFrom('rutinaclub://i/nnKRwiEx'), const InviteRef.code('nnKRwiEx'));
    expect(inviteRefFrom('nnKRwiEx'), const InviteRef.code('nnKRwiEx'));
    expect(inviteRefFrom('01a262e8-feb3-7b09-bd98-3c8ee30c33a2'), const InviteRef.id('01a262e8-feb3-7b09-bd98-3c8ee30c33a2'));
  });

  test('invitación pública: quién invita solo si viene', () {
    final brand = {'color': '#2563eb', 'appTheme': 'light'};
    final pending = PublicInvitation.fromJson({
      'id': 'i1',
      'email': 'ana@correo.pe',
      'role': 'client',
      'status': 'pending',
      'expiresAt': '2026-12-17T10:00:00-05:00',
      'org': {'name': 'Gym Titan', 'kind': 'gym', 'brand': brand},
      'invitedBy': {'name': 'Karla Mendoza', 'image': 'http://api/api/public/invitations/i1/foto?v=1'},
    });
    expect(pending.inviterName, 'Karla Mendoza');
    expect(pending.inviterImage, 'http://api/api/public/invitations/i1/foto?v=1');
    final done = PublicInvitation.fromJson({
      'id': 'i1',
      'email': 'ana@correo.pe',
      'role': 'client',
      'status': 'accepted',
      'org': {'name': 'Gym Titan', 'kind': 'gym', 'brand': brand},
    });
    expect(done.inviterName, isNull);
    expect(done.inviterImage, isNull);
  });

  test('descanso: segundos, minutos justos o con segundos', () {
    expect(restLabel(90), '90 s');
    expect(restLabel(120), '2 min');
    expect(restLabel(150), '2:30 min');
  });

  test('fotos: autor, quienes leyeron, evento read y la persona del aviso', () {
    final m = Message.fromJson({
      'id': 'm1',
      'author': {'id': 'k', 'name': 'Karla Mendoza', 'role': 'trainer', 'image': '/api/avatars/k.webp'},
      'body': 'Hola',
      'photoUrls': [],
      'readBy': [
        {'id': 'v', 'name': 'Valeria Torres', 'image': null},
      ],
      'createdAt': '2026-12-08T10:00:00.000-05:00',
    });
    expect(m.authorImage, '/api/avatars/k.webp');
    expect(m.readBy.single, (id: 'v', name: 'Valeria Torres', image: null));
    expect(m.copyWith(pending: true).authorImage, '/api/avatars/k.webp');
    final r = ThreadRead.fromJson({
      'person': {'id': 'k', 'name': 'Karla Mendoza', 'image': '/api/avatars/k.webp'},
      'lastReadAt': '2026-12-08T10:00:00.000-05:00',
    });
    expect(r.personImage, '/api/avatars/k.webp');
    final n = AppNotification.fromJson({
      'id': 'n1',
      'kind': 'message',
      'title': 'Karla te escribió',
      'body': '',
      'data': {},
      'org': null,
      'person': {'id': 'k', 'name': 'Karla Mendoza', 'image': null},
      'createdAt': '2026-12-08T10:00:00.000-05:00',
      'readAt': null,
    });
    expect(n.person, (id: 'k', name: 'Karla Mendoza', image: null));
    expect(n.read().person?.name, 'Karla Mendoza');
    expect(AppNotification.fromJson({'id': 'n2', 'kind': 'membership_expiring', 'person': null}).person, isNull);
  });

  test('ejercicio por tiempo: "30 s", sin repeticiones en cero', () {
    final timed = RoutineExercise.fromJson({
      'id': 'x',
      'order': 0,
      'exercise': {'id': 'e', 'name': 'Plancha'},
      'sets': 3,
      'repsMin': 0,
      'repsMax': 0,
      'restSeconds': 45,
      'durationS': 30,
    });
    expect(timed.timed, isTrue);
    expect(timed.repsLabel, '30 s');
    final reps = RoutineExercise.fromJson({'id': 'y', 'order': 1, 'exercise': {'id': 'f', 'name': 'Remo'}, 'sets': 3, 'repsMin': 10, 'repsMax': 15});
    expect(reps.timed, isFalse);
    expect(reps.repsLabel, '10–15');
  });

  test('un 409 de la IA trae el motivo en details.reason', () {
    final e = ApiException.from(DioException(
      requestOptions: RequestOptions(path: '/x'),
      response: Response(
        requestOptions: RequestOptions(path: '/x'),
        statusCode: 409,
        data: {
          'error': {'code': 'conflict', 'message': 'El plan cambió.', 'details': {'reason': 'SUPERSEDED', 'current': 2}},
        },
      ),
    ));
    expect(e.reason, 'SUPERSEDED');
    expect(e.details?['current'], 2);
  });

  group('minutos del día: un solo cálculo con la API', () {
    Json ex(String id, int sets, int repsMax, int rest) => {
      'id': id,
      'order': 0,
      'exercise': {'id': 'e$id', 'name': 'Ejercicio $id'},
      'sets': sets,
      'repsMin': 8,
      'repsMax': repsMax,
      'restSeconds': rest,
    };
    final rows = [ex('1', 3, 12, 90), ex('2', 4, 15, 60)];

    test('usa los minutos que manda la API', () {
      final day = RoutineDay.fromJson({'id': 'd', 'name': 'Día A', 'order': 1, 'estMinutes': 35, 'exercises': rows});
      expect(day.estimatedMinutes, 35);
      expect(RoutineDay.fromJson(day.toJson()).estimatedMinutes, 35);
    });

    test('sin ellos, la misma cuenta que estimateDayMinutes (apps/api/test/ai-aprobar.test.ts da 18)', () {
      final day = RoutineDay.fromJson({'id': 'd', 'name': 'Día A', 'order': 1, 'exercises': rows});
      expect(day.estimatedMinutes, 18);
    });
  });
}
