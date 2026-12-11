import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api/api_client.dart';
import '../core/push.dart';
import '../core/storage/stores.dart';
import '../data/repositories.dart';
import '../data/workout_sync.dart';
import '../pro/fake.dart';
import '../pro/repository.dart';

/// Todo lo que toca afuera (API y almacenamiento). En pruebas se reemplaza con `overrides`.
class Services {
  Services({
    required this.api,
    required this.secure,
    required this.local,
    this.push = const NoPush(),
    ProRepository? pro,
    AiRepository? ai,
    Dictation? dictation,
  })  : pro = pro ?? FakeProRepository(),
        ai = ai ?? FakeAiRepository(),
        dictation = dictation ?? FakeDictation(),
        auth = AuthRepository(api),
        account = AccountRepository(api),
        training = TrainingRepository(api),
        food = FoodRepository(api),
        tracking = TrackingRepository(api),
        notifications = NotificationsRepository(api);

  final ApiClient api;

  /// El token.
  final KeyValueStore secure;

  /// Caché y sesiones de entrenamiento sin sincronizar.
  final KeyValueStore local;
  final AuthRepository auth;
  final AccountRepository account;
  final TrainingRepository training;
  final FoodRepository food;
  final TrackingRepository tracking;
  final NotificationsRepository notifications;

  /// Avisos push del sistema ([NoPush] sin Firebase y en pruebas).
  final PushService push;

  /// Lo del profesional y la IA. Mientras la API de la IA no esté aprobada (docs/API-IA.md) van
  /// las implementaciones falsas; las reales entran aquí sin tocar las pantallas.
  final ProRepository pro;
  final AiRepository ai;
  final Dictation dictation;

  late final WorkoutStore workouts = WorkoutStore(training, local);
}

final servicesProvider = Provider<Services>((ref) => throw UnimplementedError('servicesProvider sin configurar'));
