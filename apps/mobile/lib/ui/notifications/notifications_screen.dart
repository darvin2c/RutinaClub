import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/push.dart';
import '../../core/theme/app_theme.dart';
import '../../models/notification.dart';
import '../../state/catalog.dart';
import '../../state/data.dart';
import '../../state/mode.dart';
import '../../state/notifications.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../auth/auth_screens.dart' show FormScaffold;
import '../catalog/request_screen.dart' show enterHiredSpace;
import '../direct/coach_screen.dart' show coachStateProvider;
import '../pro/home.dart' show proHomeProvider;
import '../common.dart';
import '../profile/profile_screen.dart' show SectionLabel, SettingsGroup;
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../fx/skeleton.dart';

/// Ícono de cada tipo de aviso.
IconData notificationIcon(String kind) => switch (kind) {
      'message' => Icons.chat_bubble_rounded,
      'checkin_reviewed' || 'checkin_submitted' => Icons.fact_check_rounded,
      'checkin_reminder' => Icons.monitor_weight_rounded,
      'routine_assigned' || 'routine_changed' => Icons.fitness_center_rounded,
      'workout_reminder' => Icons.local_fire_department_rounded,
      'diet_assigned' || 'diet_changed' => Icons.restaurant_menu_rounded,
      'meal_reminder' => Icons.photo_camera_rounded,
      'membership_expiring' => Icons.event_rounded,
      _ => Icons.notifications_rounded,
    };

/// La cara de un aviso: la foto (o iniciales) de quien escribió o de quien trata, con el ícono del
/// tipo en una insignia abajo a la derecha. Sin persona (recordatorios, membresía), el ícono solo.
class NotificationFace extends StatelessWidget {
  const NotificationFace({
    super.key,
    required this.notification,
    required this.brand,
    this.size = 44,
    this.active = true,
    this.ring,
  });

  final AppNotification notification;
  final BrandColors brand;
  final double size;

  /// Sin leer (bandeja) o recién llegado (tarjeta en vivo): con el degradado de la marca.
  final bool active;

  /// Color de lo que hay detrás: separa la insignia de la cara.
  final Color? ring;

  @override
  Widget build(BuildContext context) {
    final b = brand;
    final g = b.grays;
    final n = notification;
    final icon = notificationIcon(n.kind);
    final p = n.person;
    if (p == null) {
      return AnimatedContainer(
        duration: const Duration(milliseconds: 380),
        width: size,
        height: size,
        decoration: BoxDecoration(
          gradient: active ? b.heroGradient : null,
          color: active ? null : g.secondary,
          borderRadius: BorderRadius.circular(size * 0.34),
          boxShadow: active ? [BoxShadow(color: b.glow, blurRadius: 12, offset: const Offset(0, 4))] : null,
        ),
        child: Icon(icon, size: size * 0.48, color: active ? b.fillForeground : g.mutedForeground),
      );
    }
    final badge = size * 0.46;
    return SizedBox(
      width: size + badge * 0.18,
      height: size + badge * 0.18,
      child: Stack(
        children: [
          PersonAvatar(name: p.name, image: p.image, size: size),
          Positioned(
            right: 0,
            bottom: 0,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 380),
              width: badge,
              height: badge,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: active ? b.heroGradient : null,
                color: active ? null : g.secondary,
                border: Border.all(color: ring ?? g.card, width: 2),
              ),
              child: Icon(icon, size: badge * 0.52, color: active ? b.fillForeground : g.mutedForeground),
            ),
          ),
        ],
      ),
    );
  }
}

/// Pide el permiso de avisos justo después de algo que lo justifica (mandar un mensaje, enviar el
/// check-in), una sola vez por motivo y solo si Android aún no preguntó. [context] puede ser el del
/// navegador raíz: la pantalla que lo pide puede haberse cerrado ya.
Future<void> askPushInContext(BuildContext context, {required String reason, required String title, required String message}) async {
  final container = ProviderScope.containerOf(context, listen: false);
  final s = container.read(servicesProvider);
  if (!s.push.available) return;
  final key = 'push.asked.$reason';
  if (await s.local.read(key) != null) return;
  if (await s.push.permission() != PushPermission.ask) return;
  await s.local.write(key, '1');
  if (!context.mounted) return;
  final ok = await showConfirmSheet(
    context,
    title: title,
    message: message,
    confirm: 'Activar avisos',
    cancel: 'Ahora no',
    icon: Icons.notifications_active_rounded,
  );
  if (!ok) return;
  final p = await container.read(pushProvider.notifier).enable();
  if (context.mounted && p == PushPermission.granted) showToast(context, 'Listo, te avisaremos');
}

/// Abre un aviso tocado dentro de la app (en la bandeja).
Future<void> openNotification(BuildContext context, WidgetRef ref, AppNotification n) async {
  if (n.unread) ref.read(inboxProvider.notifier).markRead([n.id]).ignore();
  if (n.route == null) return; // p. ej. la membresía: el aviso ya lo dice todo
  await openRequest(ref, GoRouter.of(context), OpenRequest(kind: n.kind, orgId: n.orgId, data: n.data));
}

/// Abre la pantalla de un aviso (tocado en el sistema, en el aviso dentro de la app o en la
/// bandeja): cambia a su organización si hace falta (la paleta se interpola) y lo marca leído.
Future<void> openRequest(WidgetRef ref, GoRouter router, OpenRequest r) async {
  final session = ref.read(sessionProvider);
  final org = r.orgId;
  if (org != null && org != session.activeOrgId && session.memberships.any((m) => m.org.id == org)) {
    await ref.read(sessionProvider.notifier).selectOrg(org);
  }
  final id = r.notificationId;
  if (id != null) {
    final unread = ref.read(unreadProvider.notifier);
    ref.read(servicesProvider).notifications.markRead([id]).then((_) => unread.refresh(), onError: (_) {}).ignore();
  }
  // Aceptada: ya es cliente del profesional, en su espacio.
  if (r.kind == 'hire_decided' && r.data['status'] == 'accepted') {
    await enterHiredSpace(ref, hireOrgId: r.data['orgId']);
  }
  refreshFor(ref, r.kind);
  final pro = ref.read(modeProvider) == AppMode.professional;
  goToNotificationRoute(router, routeForNotification(r.kind, data: r.data, pro: pro) ?? '/avisos');
}

/// Lo que cambió según el aviso (el plan, los check-ins) se vuelve a pedir: la pantalla que abre
/// ya lo muestra al día.
void refreshFor(WidgetRef ref, String kind) {
  switch (kind) {
    case 'routine_assigned' || 'routine_changed' || 'diet_assigned' || 'diet_changed':
      ref.invalidate(planProvider);
    case 'checkin_reviewed':
      ref.invalidate(checkinsProvider);
      ref.invalidate(progressProvider);
    case 'plan_auto_adjusted':
      ref.invalidate(planProvider);
      ref.invalidate(coachStateProvider);
    case 'hire_request':
      ref.invalidate(incomingRequestsProvider);
      ref.invalidate(proHomeProvider);
    case 'hire_decided':
      ref.invalidate(myHireRequestsProvider);
    case 'review_received':
      ref.invalidate(myProProfileProvider);
      ref.invalidate(proReviewsProvider);
  }
}

/// Las pestañas se abren en su lugar; las pantallas encima de una pestaña (el check-in) se abren
/// sobre ella, para que "volver" quede donde corresponde.
void goToNotificationRoute(GoRouter router, String route) {
  if (route == '/progreso/checkin') {
    router.go('/progreso');
    router.push(route);
  } else if (route == '/avisos') {
    router.push(route);
  } else {
    router.go(route);
  }
}

// ── Bandeja ────────────────────────────────────────────────────────────────

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 400) ref.read(inboxProvider.notifier).loadMore();
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _readAll() async {
    HapticFeedback.mediumImpact();
    try {
      await ref.read(inboxProvider.notifier).markRead();
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final inbox = ref.watch(inboxProvider);
    final unread = ref.watch(unreadProvider).total;
    final permission = ref.watch(pushProvider);
    final manyOrgs = ref.watch(sessionProvider.select((s) => s.memberships.length > 1));
    final showPushCard = permission != null && permission != PushPermission.granted;

    final slivers = <Widget>[
      SliverToBoxAdapter(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 14, 22, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Avisos', style: TextStyle(fontSize: 34, fontWeight: FontWeight.w800, letterSpacing: -1.2, height: 1.12)),
              const SizedBox(height: 6),
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 250),
                layoutBuilder: (current, previous) => Stack(alignment: Alignment.centerLeft, children: [...previous, ?current]),
                child: Text(
                  unread == 0 ? 'Estás al día.' : (unread == 1 ? '1 sin leer' : '$unread sin leer'),
                  key: ValueKey(unread == 0),
                  style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, color: b.grays.mutedForeground),
                ),
              ),
              AnimatedSize(
                duration: const Duration(milliseconds: 320),
                curve: Curves.easeOutCubic,
                child: showPushCard
                    ? Padding(padding: const EdgeInsets.only(top: 18), child: PushCard(permission: permission))
                    : const SizedBox(width: double.infinity),
              ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    ];

    switch (inbox) {
      case AsyncData(:final value) when value.items.isEmpty:
        slivers.add(const SliverFillRemaining(hasScrollBody: false, child: _Empty()));
      case AsyncData(:final value):
        slivers.addAll(_grouped(value.items, manyOrgs));
        if (value.nextCursor != null) {
          slivers.add(
            SliverToBoxAdapter(
              child: Padding(padding: const EdgeInsets.all(24), child: Center(child: PulseDots(color: b.fill))),
            ),
          );
        }
      case AsyncError(:final error):
        slivers.add(
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(22),
              child: ErrorBox(error: error, onRetry: () => ref.invalidate(inboxProvider)),
            ),
          ),
        );
      default:
        slivers.add(const SliverToBoxAdapter(child: _InboxSkeleton()));
    }
    slivers.add(SliverToBoxAdapter(child: SizedBox(height: 28 + MediaQuery.paddingOf(context).bottom)));

    return Scaffold(
      backgroundColor: b.grays.canvas,
      body: BrandBackdrop(
        child: SafeArea(
          bottom: false,
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 8, 14, 0),
                child: Row(
                  children: [
                    RoundIconButton(
                      icon: Icons.arrow_back_rounded,
                      tooltip: 'Volver',
                      onTap: () => context.canPop() ? context.pop() : context.go('/hoy'),
                    ),
                    const Spacer(),
                    // Con letra grande, la pastilla se achica en vez de empujar los botones fuera.
                    Flexible(
                      flex: 20,
                      child: AnimatedOpacity(
                      duration: const Duration(milliseconds: 220),
                      opacity: unread > 0 ? 1 : 0,
                      child: IgnorePointer(
                        ignoring: unread == 0,
                        child: Pressable(
                          key: const Key('inbox-read-all'),
                          scale: 0.95,
                          onTap: _readAll,
                          child: Container(
                            height: 44,
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(22)),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.done_all_rounded, size: 18, color: b.softForeground),
                                const SizedBox(width: 6),
                                Flexible(
                                  child: Text(
                                    'Marcar leídos',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: b.softForeground),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                    ),
                    const SizedBox(width: 6),
                    RoundIconButton(
                      key: const Key('inbox-settings'),
                      icon: Icons.tune_rounded,
                      tooltip: 'Ajustes de avisos',
                      onTap: () => context.push('/avisos/ajustes'),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: RefreshIndicator(
                  color: b.fill,
                  onRefresh: () async {
                    await Future.wait([
                      ref.read(inboxProvider.notifier).reload(),
                      ref.read(unreadProvider.notifier).refresh(),
                    ]);
                  },
                  child: CustomScrollView(
                    key: const Key('inbox-list'),
                    controller: _scroll,
                    physics: const AlwaysScrollableScrollPhysics(),
                    slivers: slivers,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// Por día: Hoy, Ayer, Esta semana, Antes.
  List<Widget> _grouped(List<AppNotification> items, bool manyOrgs) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    String groupOf(DateTime t) {
      final days = today.difference(DateTime(t.year, t.month, t.day)).inDays;
      if (days <= 0) return 'Hoy';
      if (days == 1) return 'Ayer';
      if (days < 7) return 'Esta semana';
      return 'Antes';
    }

    final out = <Widget>[];
    String? current;
    var batch = <AppNotification>[];
    var index = 0;
    void flush() {
      if (batch.isEmpty) return;
      final list = batch;
      final start = index;
      out.add(
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(22, 0, 22, 0),
            child: SectionLabel(current!),
          ),
        ),
      );
      out.add(
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverList.builder(
            itemCount: list.length,
            itemBuilder: (context, i) => Entrance(
              key: ValueKey(list[i].id),
              index: (start + i).clamp(0, 8),
              dy: 16,
              child: Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: NotificationTile(
                  notification: list[i],
                  showOrg: manyOrgs,
                  onTap: () => openNotification(context, ref, list[i]),
                ),
              ),
            ),
          ),
        ),
      );
      index += list.length;
      batch = [];
    }

    for (final n in items) {
      final g = groupOf(n.createdAt);
      if (g != current) {
        flush();
        current = g;
      }
      batch.add(n);
    }
    flush();
    return out;
  }
}

/// Un aviso: los sin leer llevan el ícono con el degradado de la marca, fondo teñido y un punto.
class NotificationTile extends StatelessWidget {
  const NotificationTile({super.key, required this.notification, required this.onTap, this.showOrg = false});
  final AppNotification notification;
  final VoidCallback onTap;
  final bool showOrg;

  @override
  Widget build(BuildContext context) {
    final n = notification;
    final b = context.brand;
    final g = b.grays;
    final unread = n.unread;
    final meta = [agoText(n.createdAt), if (showOrg && n.orgName != null) n.orgName!].join(' · ');
    return Semantics(
      button: true,
      label: '${unread ? 'Sin leer. ' : ''}${n.title}. ${n.body}. $meta',
      onTap: onTap, // excludeSemantics se lleva el del Pressable
      excludeSemantics: true,
      child: Pressable(
        key: Key('notification-${n.id}'),
        scale: 0.98,
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 380),
          curve: Curves.easeOutCubic,
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 14),
          decoration: BoxDecoration(
            color: unread ? Color.lerp(g.card, b.soft, b.dark ? 0.5 : 0.55) : g.card.withValues(alpha: b.dark ? 0.7 : 0.85),
            borderRadius: BorderRadius.circular(24),
            border: Border.all(
              color: unread ? b.fill.withValues(alpha: 0.28) : (b.dark ? Colors.white.withValues(alpha: 0.05) : g.border.withValues(alpha: 0.5)),
            ),
            boxShadow: unread ? b.softShadow : null,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              NotificationFace(notification: n, brand: b, active: unread),
              const SizedBox(width: 13),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Text(
                            n.title,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 15, height: 1.25, fontWeight: unread ? FontWeight.w800 : FontWeight.w700),
                          ),
                        ),
                        AnimatedScale(
                          duration: const Duration(milliseconds: 300),
                          curve: Curves.easeOutBack,
                          scale: unread ? 1 : 0,
                          child: Container(
                            margin: const EdgeInsets.only(left: 8, top: 5),
                            width: 9,
                            height: 9,
                            decoration: BoxDecoration(color: b.fill, shape: BoxShape.circle),
                          ),
                        ),
                      ],
                    ),
                    if (n.body.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(
                        n.body,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13.5, height: 1.35, fontWeight: FontWeight.w500, color: g.mutedForeground),
                      ),
                    ],
                    const SizedBox(height: 6),
                    Text(meta, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground.withValues(alpha: 0.85))),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Invita a recibir los avisos con la app cerrada. Si Android ya no deja preguntar, lleva a sus
/// ajustes.
class PushCard extends ConsumerWidget {
  const PushCard({super.key, required this.permission});
  final PushPermission permission;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    // La letra sobre el color: blanca en un color fuerte (el naranja incluido), grafito en uno claro.
    final ink = b.onMesh;
    final blocked = permission == PushPermission.blocked;
    return Container(
      key: const Key('push-card'),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        gradient: b.heroGradient,
        borderRadius: BorderRadius.circular(26),
        boxShadow: [BoxShadow(color: b.glow, blurRadius: 22, offset: const Offset(0, 10))],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(color: b.meshChip(0.2), borderRadius: BorderRadius.circular(14)),
                child: Icon(Icons.notifications_active_rounded, color: ink, size: 21),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  'Que no se te pase nada',
                  style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800, color: ink),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            blocked
                ? 'Los avisos de Rutina Club están apagados en Android. Actívalos en sus ajustes para enterarte cuando tu entrenador te escriba o cambie tu plan.'
                : 'Te avisamos cuando tu entrenador te escriba, revise tu check-in o cambie tu plan, aunque la app esté cerrada.',
            style: TextStyle(fontSize: 13.5, height: 1.4, fontWeight: FontWeight.w600, color: b.meshInk(0.9)),
          ),
          const SizedBox(height: 14),
          Pressable(
            key: const Key('push-enable'),
            scale: 0.96,
            onTap: () async {
              // Con el permiso dado la tarjeta se va: el aviso se pide a la capa de arriba.
              final overlay = Overlay.of(context, rootOverlay: true);
              final brand = BrandColors.read(context);
              final p = await ref.read(pushProvider.notifier).enable();
              if (p == PushPermission.granted) showToastIn(overlay, 'Listo, te avisaremos', brand: brand);
            },
            child: Container(
              height: 46,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: ink, borderRadius: BorderRadius.circular(23)),
              child: Text(
                blocked ? 'Abrir ajustes de Android' : 'Activar avisos',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: b.fill),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty();

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Padding(
      key: const Key('inbox-empty'),
      padding: const EdgeInsets.fromLTRB(40, 20, 40, 80),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            width: 92,
            height: 92,
            decoration: BoxDecoration(
              gradient: b.heroGradient,
              shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: b.glow, blurRadius: 30, offset: const Offset(0, 12))],
            ),
            child: Icon(Icons.notifications_none_rounded, size: 44, color: b.fillForeground),
          )
              .animate(onPlay: (c) => Motion.reduced(context) ? null : c.repeat(reverse: true))
              .rotate(begin: -0.02, end: 0.02, duration: 1400.ms, curve: Curves.easeInOut),
          const SizedBox(height: 22),
          const Text('Nada por ahora', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Muted(
            'Aquí verás los mensajes de tu entrenador, los cambios de tu plan y tus recordatorios.',
            size: 14.5,
            align: TextAlign.center,
          ),
        ],
      ),
    );
  }
}

class _InboxSkeleton extends StatelessWidget {
  const _InboxSkeleton();

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 30, 16, 0),
        child: Shimmer(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (var i = 0; i < 5; i++) ...[const Bone(height: 92, radius: 24), const SizedBox(height: 8)],
            ],
          ),
        ),
      );
}

// ── Ajustes de avisos ──────────────────────────────────────────────────────

const _weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

class NotificationPrefsScreen extends ConsumerWidget {
  const NotificationPrefsScreen({super.key});

  Future<void> _save(BuildContext context, WidgetRef ref, NotificationPrefs next) async {
    HapticFeedback.selectionClick();
    try {
      await ref.read(notificationPrefsProvider.notifier).save(next);
    } catch (e) {
      if (context.mounted) showToast(context, ApiException.from(e).message, error: true);
    }
  }

  Future<String?> _pickTime(BuildContext context, String current) async {
    final parts = current.split(':');
    final picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: int.tryParse(parts.first) ?? 18, minute: int.tryParse(parts.last) ?? 0),
      helpText: 'ELIGE LA HORA',
      cancelText: 'Cancelar',
      confirmText: 'Listo',
    );
    if (picked == null) return null;
    return '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(notificationPrefsProvider);
    final permission = ref.watch(pushProvider);
    return FormScaffold(
      back: true,
      title: 'Ajustes de avisos',
      subtitle: 'Elige qué te avisamos y a qué hora te lo recordamos.',
      children: [
        if (permission != null && permission != PushPermission.granted) ...[PushCard(permission: permission), const SizedBox(height: 6)],
        AsyncBody<NotificationPrefs>(
          value: prefs,
          onRetry: () => ref.invalidate(notificationPrefsProvider),
          loading: const Shimmer(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [Bone(height: 80, radius: 28), SizedBox(height: 40), Bone(height: 280, radius: 28)],
            ),
          ),
          builder: (p) {
            Future<void> save(NotificationPrefs next) => _save(context, ref, next);
            final on = p.push;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SettingsGroup(
                  children: [
                    SwitchRow(
                      key: const Key('prefs-push'),
                      icon: Icons.phone_android_rounded,
                      title: 'Avisos en el teléfono',
                      subtitle: on ? 'Te llegan aunque la app esté cerrada' : 'Solo los verás aquí, en Avisos',
                      value: on,
                      onChanged: (v) => save(p.copyWith(push: v)),
                    ),
                  ],
                ),
                AnimatedOpacity(
                  duration: const Duration(milliseconds: 250),
                  opacity: on ? 1 : 0.5,
                  child: IgnorePointer(
                    ignoring: !on,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const SectionLabel('Qué te avisamos'),
                        SettingsGroup(
                          children: [
                            SwitchRow(
                              key: const Key('prefs-messages'),
                              icon: Icons.chat_bubble_rounded,
                              title: 'Mensajes',
                              subtitle: 'Cuando tu entrenador te escribe',
                              value: p.messages,
                              onChanged: (v) => save(p.copyWith(messages: v)),
                            ),
                            SwitchRow(
                              key: const Key('prefs-checkins'),
                              icon: Icons.fact_check_rounded,
                              title: 'Check-ins',
                              subtitle: 'Cuando revisa tu check-in',
                              value: p.checkins,
                              onChanged: (v) => save(p.copyWith(checkins: v)),
                            ),
                            SwitchRow(
                              key: const Key('prefs-plan'),
                              icon: Icons.fitness_center_rounded,
                              title: 'Rutina y dieta',
                              subtitle: 'Cuando te asigna o cambia el plan',
                              value: p.plan,
                              onChanged: (v) => save(p.copyWith(plan: v)),
                            ),
                            SwitchRow(
                              key: const Key('prefs-membership'),
                              icon: Icons.event_rounded,
                              title: 'Membresía',
                              subtitle: 'Cuando está por vencer',
                              value: p.membership,
                              onChanged: (v) => save(p.copyWith(membership: v)),
                            ),
                          ],
                        ),
                        const SectionLabel('Recordatorios'),
                        SettingsGroup(
                          children: [
                            _ReminderRow(
                              key: const Key('prefs-workout'),
                              icon: Icons.local_fire_department_rounded,
                              title: 'Entrenar',
                              subtitle: 'Si aún no entrenaste ese día',
                              reminder: p.workoutReminder,
                              onToggle: (v) => save(p.copyWith(workoutReminder: p.workoutReminder.copyWith(enabled: v))),
                              onTime: () async {
                                final t = await _pickTime(context, p.workoutReminder.time);
                                if (t != null) await save(p.copyWith(workoutReminder: p.workoutReminder.copyWith(time: t)));
                              },
                            ),
                            _ReminderRow(
                              key: const Key('prefs-meal'),
                              icon: Icons.photo_camera_rounded,
                              title: 'Comidas',
                              subtitle: 'Si no registraste nada ese día',
                              reminder: p.mealReminder,
                              onToggle: (v) => save(p.copyWith(mealReminder: p.mealReminder.copyWith(enabled: v))),
                              onTime: () async {
                                final t = await _pickTime(context, p.mealReminder.time);
                                if (t != null) await save(p.copyWith(mealReminder: p.mealReminder.copyWith(time: t)));
                              },
                            ),
                            _ReminderRow(
                              key: const Key('prefs-weekly'),
                              icon: Icons.monitor_weight_rounded,
                              title: 'Check-in semanal',
                              subtitle: 'Peso y medidas, una vez por semana',
                              reminder: p.weeklyCheckin,
                              onToggle: (v) => save(p.copyWith(weeklyCheckin: p.weeklyCheckin.copyWith(enabled: v))),
                              onTime: () async {
                                final t = await _pickTime(context, p.weeklyCheckin.time);
                                if (t != null) await save(p.copyWith(weeklyCheckin: p.weeklyCheckin.copyWith(time: t)));
                              },
                              days: PillChoice<int>(
                                key: const Key('prefs-weekday'),
                                options: const [1, 2, 3, 4, 5, 6, 7],
                                selected: p.weeklyCheckin.weekday,
                                label: (d) => _weekdays[d - 1],
                                onSelect: (d) => save(p.copyWith(weeklyCheckin: p.weeklyCheckin.copyWith(weekday: d))),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 14, 8, 0),
                  child: Muted('Las horas son las de tu gym o entrenador.', size: 12.5),
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// Fila con interruptor.
class SwitchRow extends StatelessWidget {
  const SwitchRow({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.value,
    required this.onChanged,
  });
  final IconData icon;
  final String title;
  final String subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return MergeSemantics(
      child: InkWell(
        onTap: () => onChanged(!value),
        borderRadius: BorderRadius.circular(22),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(14)),
                child: Icon(icon, size: 21, color: b.softForeground),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 2),
                    Muted(subtitle, size: 13),
                  ],
                ),
              ),
              Switch(
                value: value,
                activeThumbColor: b.fillForeground,
                activeTrackColor: b.fill,
                onChanged: onChanged,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Un recordatorio: interruptor y, si está activo, la hora (y los días) para cambiarla.
class _ReminderRow extends StatelessWidget {
  const _ReminderRow({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.reminder,
    required this.onToggle,
    required this.onTime,
    this.days,
  });
  final IconData icon;
  final String title;
  final String subtitle;
  final Reminder reminder;
  final ValueChanged<bool> onToggle;
  final VoidCallback onTime;
  final Widget? days;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SwitchRow(icon: icon, title: title, subtitle: subtitle, value: reminder.enabled, onChanged: onToggle),
        AnimatedSize(
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: !reminder.enabled
              ? const SizedBox(width: double.infinity)
              : Padding(
                  padding: const EdgeInsets.fromLTRB(70, 0, 14, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (days != null) ...[days!, const SizedBox(height: 10)],
                      Semantics(
                        button: true,
                        label: 'Hora: ${reminder.time}. Cambiar',
                        onTap: onTime, // excludeSemantics se lleva el del Pressable
                        excludeSemantics: true,
                        child: Pressable(
                          key: key is ValueKey<String> ? Key('${(key! as ValueKey<String>).value}-time') : null,
                          scale: 0.95,
                          onTap: onTime,
                          child: Container(
                            height: 40,
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(20)),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.schedule_rounded, size: 18, color: b.softForeground),
                                const SizedBox(width: 8),
                                Text(
                                  reminder.time,
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w800,
                                    color: b.softForeground,
                                    fontFeatures: const [FontFeature.tabularFigures()],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
        ),
      ],
    );
  }
}
