import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api/api_client.dart';
import '../models/diet.dart';
import '../models/json.dart';
import '../models/org.dart';
import '../models/tracking.dart';
import '../models/training.dart';
import 'notifications.dart';
import 'services.dart';
import 'session.dart';

/// Hoy, en el calendario del teléfono (`YYYY-MM-DD`).
final todayProvider = Provider<String>((ref) => dayKey(DateTime.now()));

/// El plan del cliente en la organización activa. Se guarda en el teléfono para abrir sin red.
final planProvider = FutureProvider<Plan>((ref) async {
  final orgId = ref.watch(activeOrgIdProvider);
  ref.watch(offlineProvider);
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

/// Lo comido en un día. Se guarda el último leído para mostrarlo sin red.
final foodDayProvider = FutureProvider.family<FoodDay, String>((ref, date) async {
  final orgId = ref.watch(activeOrgIdProvider);
  ref.watch(offlineProvider);
  final s = ref.read(servicesProvider);
  final key = 'cache.food.$orgId.$date';
  try {
    final raw = await s.api.get('/api/food-logs', query: {'date': date});
    await s.local.writeJson(key, raw);
    return FoodDay.fromJson(asJson(raw));
  } on ApiException catch (e) {
    final cached = e.offline ? await s.local.readJson(key) : null;
    if (cached == null) rethrow;
    return FoodDay.fromJson(cached);
  }
});

/// El pedido de cambio de hoy que importa mostrar: el abierto o el último decidido hoy.
final todayChangeProvider = FutureProvider<ChangeRequest?>((ref) async {
  final orgId = ref.watch(activeOrgIdProvider);
  if (orgId == null) return null;
  // Llega la decisión (o vence): el pedido y el plan de hoy cambian.
  final live = ref.watch(notificationsLiveProvider);
  final sub = live?.events.listen((n) {
    if (n.kind.startsWith('change_request')) {
      ref
        ..invalidateSelf()
        ..invalidate(planProvider);
    }
  });
  ref.onDispose(() => sub?.cancel());
  final today = ref.watch(todayProvider);
  try {
    final all = await ref.read(servicesProvider).training.changeRequests();
    final mine = all.where((r) => r.date == today && r.status != 'canceled').toList();
    return mine.where((r) => r.open).firstOrNull ?? mine.firstOrNull;
  } catch (_) {
    // Sin pedidos (o sin red): Hoy sigue igual.
    return null;
  }
});

final exchangeGroupsProvider = FutureProvider<Map<String, String>>((ref) async {
  ref.watch(activeOrgIdProvider);
  ref.watch(offlineProvider);
  try {
    final groups = await ref.read(servicesProvider).food.exchangeGroups();
    return {for (final g in groups) g.key: g.name};
  } on ApiException {
    return {};
  }
});

/// Los últimos entrenamientos terminados (para corregirlos o borrarlos desde Entreno).
final recentWorkoutsProvider = FutureProvider<List<Workout>>((ref) async {
  ref.watch(activeOrgIdProvider);
  ref.watch(offlineProvider);
  final list = await ref.read(servicesProvider).training.workouts(limit: 10);
  return [for (final w in list) if (w.finishedAt != null) w];
});

final progressProvider = FutureProvider<Progress>((ref) async {
  ref.watch(activeOrgIdProvider);
  ref.watch(offlineProvider);
  return ref.read(servicesProvider).tracking.progress();
});

final checkinsProvider = FutureProvider<List<Checkin>>((ref) async {
  ref.watch(activeOrgIdProvider);
  ref.watch(offlineProvider);
  final list = await ref.read(servicesProvider).tracking.checkins();
  list.sort((a, b) => b.date.compareTo(a.date));
  return list;
});

/// Mi equipo en la organización activa (para el botón de WhatsApp).
final teamProvider = FutureProvider<ClientTeam>((ref) async {
  ref.watch(activeOrgIdProvider);
  ref.watch(offlineProvider);
  final me = ref.watch(meProvider);
  if (me == null) return const ClientTeam();
  try {
    return await ref.read(servicesProvider).account.myTeam(me.id);
  } on ApiException {
    return const ClientTeam();
  }
});

/// Quién armó su plan, para mostrarlo. Si lo armó su entrenador IA (`createdBy.kind: 'ai'`, o
/// cualquier plan de su espacio personal con una API sin ese campo), no la persona que figure
/// como autora («Con Ana Torres» siendo ella Ana).
final planAuthorProvider = Provider<({String name, bool ai})>((ref) {
  final routine = ref.watch(planProvider).value?.routine;
  final personal = ref.watch(sessionProvider).active?.org.kind == 'personal';
  if (personal || (routine?.byAi ?? false)) return (name: 'tu entrenador IA', ai: true);
  return (name: routine?.createdByName ?? '', ai: false);
});
