import 'dart:io';

import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/core/storage/stores.dart';
import 'package:easygym/data/workout_sync.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/models/tracking.dart';
import 'package:easygym/models/training.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';

void main() {
  late FakeApi api;

  setUp(() => api = demoApi());

  test('entrar guarda el token y lo manda como Bearer con la organización activa', () async {
    final s = fakeServices(api);
    final token = await s.auth.signIn(email: 'lucia@demo.pe', password: 'demo1234');
    expect(token, 'tok-123');
    s.api
      ..token = token
      ..orgId = 'org-1';
    await s.account.me();
    final req = api.calls('GET', '/api/me').single;
    expect(req.headers['Authorization'], 'Bearer tok-123');
    expect(req.headers['X-Org-Id'], 'org-1');
  });

  test('contraseña mala: error con el mensaje de la API', () async {
    final s = fakeServices(api);
    await expectLater(
      s.auth.signIn(email: 'lucia@demo.pe', password: 'mala'),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)),
    );
  });

  test('errores del contrato: código y mensaje en español', () async {
    api.on('POST', '/api/food-photos', (_) => const FakeResponse(429, {
          'error': {'code': 'limit_reached', 'message': 'Llegaste al tope de 6 fotos por hoy.'},
        }));
    final s = fakeServices(api);
    final img = UploadImage(bytes: File('test/fixtures/plato.jpg').readAsBytesSync(), filename: 'plato.jpg');
    await expectLater(
      s.food.analyzePhoto(img, 'Almuerzo'),
      throwsA(isA<ApiException>().having((e) => e.code, 'code', 'limit_reached').having((e) => e.message, 'message', contains('tope'))),
    );
  });

  test('sin red: ApiException.offline', () async {
    api.offline = true;
    final s = fakeServices(api);
    await expectLater(s.training.plan(), throwsA(isA<ApiException>().having((e) => e.offline, 'offline', isTrue)));
  });

  test('registro manual y confirmación de foto mandan lo del contrato', () async {
    api
      ..on('POST', '/api/food-logs', (r) => {
            'id': 'log-1',
            'date': r.json['date'],
            'mealName': r.json['mealName'],
            'food': {'id': r.json['foodId'], 'name': 'Arroz'},
            'grams': r.json['grams'],
            'macros': {'kcal': 200, 'proteinG': 4, 'carbsG': 44, 'fatG': 0.5},
            'source': 'manual',
            'photoUrl': null,
            'createdAt': '2026-12-08T13:00:00.000-05:00',
          })
      ..on('POST', '/api/food-photos', (_) => fixture('photo'))
      ..on('POST', '/api/food-photos/${(fixture('photo') as Map)['id']}/confirm', (r) => {
            'foodLog': {
              'id': 'log-2',
              'date': '2026-12-08',
              'mealName': r.json['mealName'],
              'food': {'id': r.json['foodId'], 'name': 'Pescado con arroz'},
              'grams': 225,
              'macros': {'kcal': 300, 'proteinG': 20, 'carbsG': 30, 'fatG': 8},
              'source': 'photo',
              'photoUrl': '/api/files/x.jpg',
              'createdAt': '2026-12-08T13:00:00.000-05:00',
            },
            'totals': {'kcal': 900, 'proteinG': 50, 'carbsG': 100, 'fatG': 30},
            'targets': {'kcal': 1600, 'proteinG': 110, 'carbsG': 170, 'fatG': 50},
            'message': '¡Bien! Llevas 900 de 1600 kcal.',
          });
    final s = fakeServices(api);
    final log = await s.food.log(date: '2026-12-08', mealName: 'Almuerzo', foodId: 'f1', grams: 150);
    expect(log.grams, 150);
    expect(api.calls('POST', '/api/food-logs').single.json, {'date': '2026-12-08', 'mealName': 'Almuerzo', 'foodId': 'f1', 'grams': 150.0});

    final img = UploadImage(bytes: File('test/fixtures/plato.jpg').readAsBytesSync(), filename: 'plato.jpg');
    final a = await s.food.analyzePhoto(img, 'Almuerzo');
    final c = await s.food.confirmPhoto(a.id, foodId: a.candidates.first.foodId, portionFactor: 0.5, mealName: 'Almuerzo');
    expect(c.message, contains('1600'));
    expect(c.foodLog.source, 'photo');
    expect(api.requests.last.json['portionFactor'], 0.5);
  });

  test('check-in multipart: campo data con JSON y fotos', () async {
    api.on('POST', '/api/checkins', (r) => (fixture('checkins') as List).first);
    final s = fakeServices(api);
    final img = UploadImage(bytes: File('test/fixtures/plato.jpg').readAsBytesSync(), filename: 'a.jpg');
    final c = await s.tracking.createCheckin(const CheckinInput(date: '2026-12-08', weightKg: 66.5), [img, img, img, img]);
    expect(c.weightKg, 66.5);
    final body = api.calls('POST', '/api/checkins').single.body;
    expect(body.toString(), contains('FormData'));
  });

  test('archivos: siempre a la URL base, aunque vengan con otro host', () {
    final s = fakeServices(api);
    expect(s.api.resolve('http://localhost:8790/api/files/a%2Fb.jpg'), 'http://api.test/api/files/a%2Fb.jpg');
    expect(s.api.resolve('/api/files/x.jpg'), 'http://api.test/api/files/x.jpg');
    expect(s.api.resolve('https://cdn.test/video.mp4'), 'https://cdn.test/video.mp4');
  });

  group('entrenamiento sin red', () {
    late Plan plan;
    late RoutineDay day;
    setUp(() {
      plan = Plan.fromJson(asJson(fixture('plan')));
      day = plan.routine!.days.first;
    });

    Map<String, dynamic> serverWorkout(String id) => {
          'id': id,
          'clientId': 'u1',
          'routineDayId': day.id,
          'dayName': day.name,
          'startedAt': '2026-12-08T13:00:00.000-05:00',
          'finishedAt': null,
          'sets': [
            {
              'id': 's1',
              'routineExerciseId': day.exercises.first.id,
              'exerciseId': day.exercises.first.exercise.id,
              'setNumber': 1,
              'weightKg': null,
              'reps': null,
              'done': false,
              'previous': {'weightKg': 40, 'reps': 8},
            },
          ],
        };

    test('prellena con la vez anterior y completa con la rutina', () async {
      api.on('POST', '/api/workouts', (_) => serverWorkout('w1'));
      final store = WorkoutStore(fakeServices(api).training, MemoryStore());
      final w = await store.start('org', day);
      expect(w.serverId, 'w1');
      expect(w.sets.length, day.exercises.fold<int>(0, (s, e) => s + e.sets));
      final first = w.sets.first;
      expect(first.weightKg, 40);
      expect(first.reps, 8);
    });

    test('empieza sin red, guarda local y sincroniza al volver la red', () async {
      final local = MemoryStore();
      final store = WorkoutStore(fakeServices(api).training, local);
      api.offline = true;
      final w = await store.start('org', day);
      expect(w.serverId, isNull);
      w.sets = [for (final s in w.sets) s.setNumber == 1 ? s.copyWith(done: true, weightKg: 42.5, reps: 8) : s];
      w.dirty = true;
      await store.save(w);
      expect(await store.finish(w), isFalse, reason: 'sin red no se envía');
      final saved = await store.load('org');
      expect(saved!.finishPending, isTrue);
      expect(saved.sets.where((s) => s.done), isNotEmpty);

      // Vuelve la red: se crea, se mandan las series y se termina.
      api.offline = false;
      api
        ..on('POST', '/api/workouts', (_) => serverWorkout('w9'))
        ..on('PUT', '/api/workouts/w9/sets', (r) => serverWorkout('w9'))
        ..on('POST', '/api/workouts/w9/finish', (_) => serverWorkout('w9'));
      expect(await store.sync(saved), isTrue);
      final put = api.calls('PUT', '/api/workouts/w9/sets').single.json['sets'] as List;
      expect(put.where((s) => (s as Map)['done'] == true && s['weightKg'] == 42.5), isNotEmpty);
      expect(api.calls('POST', '/api/workouts/w9/finish'), hasLength(1));
      expect(await store.load('org'), isNull, reason: 'ya no queda nada pendiente');
      // Lo hecho queda para prellenar sin red la próxima vez.
      final last = await store.lastValues('org');
      expect(last['${day.exercises.first.id}:1']?.weightKg, 42.5);
    });

    test('resumen: series, volumen y récord nuevo', () {
      final re = day.exercises.first;
      final w = ActiveWorkout(
        localId: 'l',
        orgId: 'org',
        routineDayId: day.id,
        dayName: day.name,
        startedAt: DateTime(2026, 12, 8, 10),
        finishedAt: DateTime(2026, 12, 8, 10, 50),
        sets: [
          WorkoutSet(routineExerciseId: re.id, setNumber: 1, weightKg: 50, reps: 8, done: true),
          WorkoutSet(routineExerciseId: re.id, setNumber: 2, weightKg: 45, reps: 8, done: true),
          WorkoutSet(routineExerciseId: re.id, setNumber: 3, weightKg: 45, reps: 8),
        ],
      );
      final s = WorkoutSummary.of(w, day, {re.exercise.id: 47.5}, synced: true);
      expect(s.minutes, 50);
      expect(s.setsDone, 2);
      expect(s.volumeKg, 50 * 8 + 45 * 8);
      expect(s.newRecords.single.weightKg, 50);
    });
  });
}
