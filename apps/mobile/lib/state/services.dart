import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api/api_client.dart';
import '../core/storage/stores.dart';
import '../data/repositories.dart';
import '../data/workout_sync.dart';

/// Todo lo que toca afuera (API y almacenamiento). En pruebas se reemplaza con `overrides`.
class Services {
  Services({required this.api, required this.secure, required this.local})
      : auth = AuthRepository(api),
        account = AccountRepository(api),
        training = TrainingRepository(api),
        food = FoodRepository(api),
        tracking = TrackingRepository(api);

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

  late final WorkoutStore workouts = WorkoutStore(training, local);
}

final servicesProvider = Provider<Services>((ref) => throw UnimplementedError('servicesProvider sin configurar'));
