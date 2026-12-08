import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api/api_client.dart';
import '../models/diet.dart';
import '../models/json.dart';
import '../models/org.dart';
import '../models/tracking.dart';
import '../models/training.dart';
import 'services.dart';
import 'session.dart';

/// Hoy, en el calendario del teléfono (`YYYY-MM-DD`).
final todayProvider = Provider<String>((ref) => dayKey(DateTime.now()));

/// El plan del cliente en la organización activa. Se guarda en el teléfono para abrir sin red.
final planProvider = FutureProvider<Plan>((ref) async {
  final orgId = ref.watch(activeOrgIdProvider);
  if (orgId == null) return const Plan();
  final s = ref.read(servicesProvider);
  final key = 'cache.plan.$orgId';
  try {
    final plan = await s.training.plan();
    await s.local.writeJson(key, plan.toJson());
    return plan;
  } on ApiException catch (e) {
    final cached = e.offline ? await s.local.readJson(key) : null;
    if (cached == null) rethrow;
    return Plan.fromJson(cached);
  }
});

final foodDayProvider = FutureProvider.family<FoodDay, String>((ref, date) async {
  ref.watch(activeOrgIdProvider);
  return ref.read(servicesProvider).food.day(date);
});

final exchangeGroupsProvider = FutureProvider<Map<String, String>>((ref) async {
  ref.watch(activeOrgIdProvider);
  try {
    final groups = await ref.read(servicesProvider).food.exchangeGroups();
    return {for (final g in groups) g.key: g.name};
  } on ApiException {
    return {};
  }
});

final progressProvider = FutureProvider<Progress>((ref) async {
  ref.watch(activeOrgIdProvider);
  return ref.read(servicesProvider).tracking.progress();
});

final checkinsProvider = FutureProvider<List<Checkin>>((ref) async {
  ref.watch(activeOrgIdProvider);
  final list = await ref.read(servicesProvider).tracking.checkins();
  list.sort((a, b) => b.date.compareTo(a.date));
  return list;
});

/// Mi equipo en la organización activa (para el botón de WhatsApp).
final teamProvider = FutureProvider<ClientTeam>((ref) async {
  ref.watch(activeOrgIdProvider);
  final me = ref.watch(meProvider);
  if (me == null) return const ClientTeam();
  try {
    return await ref.read(servicesProvider).account.myTeam(me.id);
  } on ApiException {
    return const ClientTeam();
  }
});

/// Récord por ejercicio (mayor peso con al menos 1 repetición), antes de la sesión de hoy.
final recordProvider = FutureProvider.family<ExerciseRecord?, String>((ref, exerciseId) async {
  ref.watch(activeOrgIdProvider);
  try {
    return (await ref.read(servicesProvider).training.history(exerciseId)).record;
  } on ApiException {
    return null;
  }
});
