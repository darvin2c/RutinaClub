import 'package:easygym/models/diet.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/models/org.dart';
import 'package:easygym/models/tracking.dart';
import 'package:easygym/models/training.dart';
import 'package:easygym/ui/auth/auth_screens.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';

/// Los modelos leen las respuestas reales de la API (docs/API.md), guardadas en test/fixtures/api.
void main() {
  test('Me: usuario y organizaciones con marca', () {
    final me = Me.fromJson(asJson(fixture('me')));
    expect(me.user.email, 'lucia@demo.pe');
    expect(me.clientMemberships, hasLength(2));
    final gym = me.memberships.first;
    expect(gym.role, Role.client);
    expect(gym.org.brand.color, '#2563eb');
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
    expect(invitationIdFrom('http://localhost:3000/invitacion/abc-123'), 'abc-123');
    expect(invitationIdFrom('https://app.easygym.pe/invitacion/XYZ?x=1'), 'XYZ');
    expect(invitationIdFrom('  abc123  '), 'abc123');
    expect(invitationIdFrom('hola mundo'), isNull);
    expect(invitationIdFrom(''), isNull);
  });
}
