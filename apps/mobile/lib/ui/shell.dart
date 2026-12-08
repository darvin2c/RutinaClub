import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../core/theme/app_theme.dart';
import '../models/org.dart';
import '../state/services.dart';
import '../state/session.dart';
import 'common.dart';

const tabs = [
  (path: '/hoy', label: 'Hoy', icon: Icons.home_outlined, selected: Icons.home_rounded),
  (path: '/entreno', label: 'Entreno', icon: Icons.fitness_center_outlined, selected: Icons.fitness_center_rounded),
  (path: '/comer', label: 'Comer', icon: Icons.restaurant_outlined, selected: Icons.restaurant_rounded),
  (path: '/progreso', label: 'Progreso', icon: Icons.insights_outlined, selected: Icons.insights_rounded),
  (path: '/mensajes', label: 'Mensajes', icon: Icons.chat_bubble_outline_rounded, selected: Icons.chat_bubble_rounded),
];

class HomeShell extends ConsumerWidget {
  const HomeShell({super.key, required this.location, required this.child});
  final String location;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final index = tabs.indexWhere((t) => location.startsWith(t.path));
    final session = ref.watch(sessionProvider);
    return Scaffold(
      body: SafeArea(bottom: false, child: session.memberships.isEmpty ? const NoOrgView() : child),
      bottomNavigationBar: session.memberships.isEmpty
          ? null
          : NavigationBar(
              selectedIndex: index < 0 ? 0 : index,
              onDestinationSelected: (i) => context.go(tabs[i].path),
              destinations: [
                for (final t in tabs)
                  NavigationDestination(icon: Icon(t.icon), selectedIcon: Icon(t.selected), label: t.label),
              ],
            ),
    );
  }
}

/// Cabecera de cada pestaña: el selector de organización y el perfil.
class TopBar extends ConsumerWidget {
  const TopBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionProvider);
    final active = session.active;
    final me = session.me?.user;
    final g = context.grays;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      child: Row(
        children: [
          Expanded(
            child: Align(
              alignment: Alignment.centerLeft,
              child: Material(
                color: g.card,
                shape: StadiumBorder(side: BorderSide(color: g.border)),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  key: const Key('org-chip'),
                  onTap: () => showOrgPicker(context, ref),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(6, 6, 12, 6),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (active != null) OrgAvatar(org: active.org, size: 36),
                        const SizedBox(width: 10),
                        Flexible(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                active?.org.name ?? 'Sin organización',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                              ),
                              Muted(
                                session.memberships.length == 1
                                    ? '1 organización'
                                    : '${session.memberships.length} organizaciones',
                                size: 11,
                                maxLines: 1,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 4),
                        const Icon(Icons.expand_more_rounded, size: 18),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          if (session.offline)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Tooltip(
                message: 'Sin conexión',
                child: Icon(Icons.cloud_off_rounded, color: g.mutedForeground),
              ),
            ),
          Material(
            color: g.card,
            shape: CircleBorder(side: BorderSide(color: g.border)),
            child: InkWell(
              key: const Key('profile-button'),
              customBorder: const CircleBorder(),
              onTap: () => context.push('/perfil'),
              child: SizedBox(
                width: 48,
                height: 48,
                child: Center(
                  child: Text(
                    _initials(me?.name ?? ''),
                    style: TextStyle(fontWeight: FontWeight.w700, color: g.mutedForeground),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  static String _initials(String name) {
    final w = name.trim().split(RegExp(r'\s+')).where((s) => s.isNotEmpty).toList();
    if (w.isEmpty) return '?';
    return (w.length > 1 ? w[0][0] + w[1][0] : w[0][0]).toUpperCase();
  }
}

class OrgAvatar extends ConsumerWidget {
  const OrgAvatar({super.key, required this.org, this.size = 36});
  final Org org;
  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = BrandColors.of(org.brand);
    final logo = org.brand.logoUrl;
    return ClipOval(
      child: SizedBox(
        width: size,
        height: size,
        child: logo != null
            ? Image.network(
                ref.read(servicesProvider).api.resolve(logo),
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => _initials(colors),
              )
            : _initials(colors),
      ),
    );
  }

  Widget _initials(BrandColors colors) => ColoredBox(
    color: colors.fill,
    child: Center(
      child: Text(
        org.initials,
        style: TextStyle(color: colors.fillForeground, fontWeight: FontWeight.w800, fontSize: size * 0.36),
      ),
    ),
  );
}

Future<void> showOrgPicker(BuildContext context, WidgetRef ref) async {
  final session = ref.read(sessionProvider);
  final picked = await showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    builder: (context) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text('Tus organizaciones', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          ),
          for (final m in session.memberships)
            ListTile(
              leading: OrgAvatar(org: m.org, size: 40),
              title: Text(m.org.name, style: const TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text([m.org.kind == 'trainer' ? 'Entrenador' : 'Gym', if (m.inactive) 'inactivo'].join(' · ')),
              trailing: m.org.id == session.activeOrgId ? const Icon(Icons.check_rounded) : null,
              onTap: () => Navigator.pop(context, m.org.id),
            ),
          ListTile(
            leading: const Icon(Icons.add_link_rounded),
            title: const Text('Aceptar otra invitación'),
            onTap: () => Navigator.pop(context, '__invite__'),
          ),
          const SizedBox(height: 8),
        ],
      ),
    ),
  );
  if (picked == null || !context.mounted) return;
  if (picked == '__invite__') {
    context.push('/invitacion');
  } else {
    await ref.read(sessionProvider.notifier).selectOrg(picked);
  }
}

/// La cuenta no es cliente de ninguna organización todavía.
class NoOrgView extends ConsumerWidget {
  const NoOrgView({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider);
    final staffOnly = (ref.watch(sessionProvider).me?.memberships ?? const []).isNotEmpty;
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        const SizedBox(height: 40),
        Text('Hola, ${me?.firstName ?? ''}', style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        Muted(
          staffOnly
              ? 'Esta app es para clientes. Para tu trabajo con el equipo usa el panel web.'
              : 'Todavía no estás en ningún gym. Pide a tu gym o a tu entrenador que te invite y pega aquí el enlace.',
          size: 15,
        ),
        const SizedBox(height: 24),
        FilledButton(onPressed: () => context.push('/invitacion'), child: const Text('Tengo una invitación')),
        const SizedBox(height: 8),
        OutlinedButton(onPressed: () => ref.read(sessionProvider.notifier).refresh(), child: const Text('Actualizar')),
        TextButton(onPressed: () => ref.read(sessionProvider.notifier).signOut(), child: const Text('Salir')),
      ],
    );
  }
}
