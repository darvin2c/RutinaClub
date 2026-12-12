import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import '../../models/org.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/motion.dart';
import '../shell.dart' show OrgAvatar;

/// Las invitaciones por correo que esperan a esta cuenta (`GET /api/me/invitations`), para aceptarlas
/// dentro de la app sin abrir el correo. Se vuelve a pedir al cambiar la cuenta o sus espacios (al
/// aceptar una, deja de estar pendiente). Sin red, ninguna: el aviso no estorba.
final pendingInvitationsProvider = FutureProvider<List<PublicInvitation>>((ref) async {
  final key = ref.watch(
    sessionProvider.select((s) => '${s.me?.user.id}:${s.memberships.map((m) => m.org.id).join(',')}'),
  );
  if (key.startsWith('null:')) return const [];
  try {
    return await ref.read(servicesProvider).account.myInvitations();
  } catch (_) {
    return const [];
  }
});

/// «como entrenador», «como cliente»…: el rol con el que entra.
String invitedAs(Role role) => switch (role) {
  Role.owner || Role.admin => 'para administrar',
  Role.trainer => 'como entrenador',
  Role.nutritionist => 'como nutricionista',
  Role.client => 'como cliente',
};

/// Abre la invitación en su pantalla (la misma del enlace del correo): marca, quién invita y «Unirme».
void openInvitation(BuildContext context, PublicInvitation inv) => context.push('/invitacion/${Uri.encodeComponent(inv.id)}');

/// Una invitación pendiente: el espacio con su marca, quién invita y con qué rol. Toca para verla.
class InvitationCard extends StatelessWidget {
  const InvitationCard({super.key, required this.invitation, this.onTap});
  final PublicInvitation invitation;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final inv = invitation;
    final own = BrandColors.of(inv.brand);
    final g = context.grays;
    final who = inv.inviterName;
    final line = '${who == null ? 'Te invitaron' : '$who te invitó'} ${invitedAs(inv.role)}';
    return Semantics(
      button: true,
      label: '${inv.orgName}. $line. Ver invitación',
      onTap: onTap ?? () => openInvitation(context, inv),
      excludeSemantics: true,
      child: Pressable(
        key: Key('pending-invitation-${inv.id}'),
        scale: 0.97,
        onTap: onTap ?? () => openInvitation(context, inv),
        child: Container(
          padding: const EdgeInsets.fromLTRB(14, 14, 12, 14),
          decoration: BoxDecoration(
            color: g.card,
            borderRadius: BorderRadius.circular(22),
            // El borde con el color del espacio que invita: anticipa cómo se verá la app.
            border: Border.all(color: own.fill.withValues(alpha: 0.55), width: 1.5),
          ),
          child: Row(
            children: [
              OrgAvatar(org: inv.org, size: 46),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(inv.orgName, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 2),
                    Text(line, style: TextStyle(fontSize: 13.5, height: 1.3, color: g.mutedForeground)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(color: own.fill, borderRadius: BorderRadius.circular(14)),
                child: Text('Ver', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: own.fillForeground)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// El aviso en la barra de arriba: un sobre con cuántas esperan. Con una, abre esa invitación; con
/// varias, la lista. Sin pendientes no ocupa lugar.
class InvitationsButton extends ConsumerWidget {
  const InvitationsButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final pending = ref.watch(pendingInvitationsProvider).value ?? const [];
    if (pending.isEmpty) return const SizedBox.shrink();
    final b = context.brand;
    final g = b.grays;
    final n = pending.length;
    void open() => n == 1 ? openInvitation(context, pending.first) : showInvitationsSheet(context, pending);
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Semantics(
        button: true,
        label: n == 1 ? 'Tienes una invitación' : 'Tienes $n invitaciones',
        onTap: open,
        excludeSemantics: true,
        child: Material(
          color: g.card.withValues(alpha: b.dark ? 0.55 : 0.8),
          shape: CircleBorder(side: BorderSide(color: (b.dark ? Colors.white : Colors.black).withValues(alpha: 0.07))),
          child: InkWell(
            key: const Key('invitations-button'),
            customBorder: const CircleBorder(),
            onTap: open,
            child: SizedBox(
              width: 48,
              height: 48,
              child: Stack(
                clipBehavior: Clip.none,
                children: [
                  Center(child: Icon(Icons.mark_email_unread_rounded, size: 23, color: b.primary)),
                  Positioned(
                    right: -2,
                    top: -2,
                    child: Container(
                      constraints: const BoxConstraints(minWidth: 20),
                      height: 20,
                      padding: const EdgeInsets.symmetric(horizontal: 5),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: b.fill,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: g.canvas, width: 2),
                      ),
                      child: Text(
                        '$n',
                        style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, color: b.fillForeground, height: 1),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Las invitaciones que esperan, en una hoja.
Future<void> showInvitationsSheet(BuildContext context, List<PublicInvitation> pending) => showModalBottomSheet<void>(
  context: context,
  showDragHandle: true,
  useRootNavigator: true,
  isScrollControlled: true,
  builder: (sheet) => SafeArea(
    child: ListView(
      key: const Key('invitations-sheet'),
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(18, 0, 18, 16),
      children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(6, 0, 6, 12),
          child: Text('Te invitaron', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.5)),
        ),
        for (final inv in pending)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: InvitationCard(
              invitation: inv,
              onTap: () {
                Navigator.of(sheet).pop();
                openInvitation(context, inv);
              },
            ),
          ),
      ],
    ),
  ),
);
