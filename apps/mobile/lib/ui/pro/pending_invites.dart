import 'package:clock/clock.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart' show RcFont;
import '../../data/repositories.dart' show LinkInvitation, PendingInvitation;
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/brand_fx.dart';
import 'invite_sheet.dart' show WhatsappButton, whatsappNumber;
import 'lists.dart' show proClientsProvider;
import 'pro_common.dart';

/// Las invitaciones de clientes que nadie aceptó todavía, en el espacio activo.
final pendingClientInvitesProvider = FutureProvider<List<PendingInvitation>>((ref) async {
  ref.watch(activeOrgIdProvider);
  final all = await ref.read(servicesProvider).account.pendingInvitations();
  return [
    for (final i in all)
      if (i.role == 'client') i,
  ];
});

/// «Vence en 5 días», «Vence mañana», «Vence hoy».
String expiresText(DateTime at) {
  final now = clock.now();
  final days = DateTime(at.year, at.month, at.day).difference(DateTime(now.year, now.month, now.day)).inDays;
  return switch (days) {
    <= 0 => 'Vence hoy',
    1 => 'Vence mañana',
    _ => 'Vence en $days días',
  };
}

/// En Clientes: a quién invitaste y todavía no entró, con reenviar o cancelar. Sin ninguna, no ocupa lugar.
class PendingInvitesSection extends ConsumerWidget {
  const PendingInvitesSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Al refrescar Clientes (deslizar hacia abajo o al volver), también: quien aceptó deja de estar aquí.
    ref.listen(proClientsProvider, (_, _) => ref.invalidate(pendingClientInvitesProvider));
    final list = ref.watch(pendingClientInvitesProvider).value ?? const <PendingInvitation>[];
    if (list.isEmpty) return const SizedBox.shrink();
    final g = context.grays;
    return Column(
      key: const Key('pending-invites'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel('Invitaciones sin aceptar', trailing: '${list.length}'),
        Surface(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              for (var i = 0; i < list.length; i++) ...[
                if (i > 0) Divider(height: 1, indent: 70, color: g.border.withValues(alpha: 0.7)),
                _InviteRow(invite: list[i]),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _InviteRow extends ConsumerWidget {
  const _InviteRow({required this.invite});
  final PendingInvitation invite;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = context.grays;
    final i = invite;
    final how = i.byLink ? ((i.phone ?? '').isNotEmpty ? 'Por WhatsApp' : 'Por enlace') : 'Por correo';
    final detail = '$how · ${expiresText(i.expiresAt)}';
    return Semantics(
      button: true,
      label: '${i.who}. Invitación sin aceptar. $detail. Reenviar o cancelar',
      onTap: () => _actions(context, ref, i),
      excludeSemantics: true,
      child: InkWell(
        key: Key('pending-invite-${i.id}'),
        onTap: () => _actions(context, ref, i),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 16, 12),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(color: g.secondary, shape: BoxShape.circle),
                child: Icon(Icons.schedule_send_rounded, size: 21, color: g.mutedForeground),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(i.who, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 1),
                    Muted(detail, size: 14),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Icon(Icons.more_horiz_rounded, color: g.mutedForeground),
            ],
          ),
        ),
      ),
    );
  }
}

enum _InviteAction { whatsapp, copy, email, cancel }

/// Lo que se puede hacer con una invitación: reenviarla (WhatsApp, enlace nuevo o correo) o cancelarla.
Future<void> _actions(BuildContext context, WidgetRef ref, PendingInvitation i) async {
  final action = await showGlassSheet<_InviteAction>(context, builder: (_) => _InviteSheet(invite: i));
  if (action == null || !context.mounted) return;
  final container = ProviderScope.containerOf(context, listen: false);
  final account = container.read(servicesProvider).account;
  try {
    switch (action) {
      case _InviteAction.cancel:
        final first = i.who.split(' ').first;
        final ok = await showConfirmSheet(
          context,
          title: '¿Cancelar la invitación de $first?',
          message: 'El enlace que le llegó deja de servir. Si después quiere entrar, lo vuelves a invitar.',
          confirm: 'Cancelar invitación',
          cancel: 'Dejarla',
          icon: Icons.person_remove_outlined,
          danger: true,
        );
        if (!ok || !context.mounted) return;
        await account.cancelInvitation(i.id);
        if (context.mounted) showToast(context, 'Cancelaste la invitación de $first.');
      case _InviteAction.email:
        await account.resendInvitation(i.id);
        if (context.mounted) showToast(context, 'Le volvimos a mandar el correo a ${i.email}.');
      case _InviteAction.whatsapp || _InviteAction.copy:
        final LinkInvitation? fresh = await account.resendInvitation(i.id);
        if (fresh == null || !context.mounted) return;
        if (action == _InviteAction.copy) {
          await Clipboard.setData(ClipboardData(text: fresh.link));
          if (context.mounted) showToast(context, 'Enlace nuevo copiado. El anterior ya no sirve.');
        } else {
          final number = whatsappNumber(i.phone ?? '');
          final uri = Uri.parse('https://wa.me/${number ?? ''}?text=${Uri.encodeComponent(fresh.whatsappText)}');
          final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
          if (!opened) {
            await Clipboard.setData(ClipboardData(text: fresh.whatsappText));
            if (context.mounted) showToast(context, 'No se abrió WhatsApp: copiamos el mensaje con el enlace nuevo.');
          }
        }
    }
    HapticFeedback.lightImpact();
  } on ApiException catch (e) {
    if (context.mounted) showToast(context, e.message, error: true);
  } finally {
    container.invalidate(pendingClientInvitesProvider);
  }
}

class _InviteSheet extends StatelessWidget {
  const _InviteSheet({required this.invite});
  final PendingInvitation invite;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final i = invite;
    final first = i.who.split(' ').first;
    void pick(_InviteAction a) => Navigator.of(context).pop(a);
    return SingleChildScrollView(
      key: const Key('pending-invite-sheet'),
      padding: sheetPadding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(i.who, style: RcFont.title(24, color: g.foreground)),
          const SizedBox(height: 6),
          Muted(
            [
              if (i.byLink) 'Todavía no entra con su enlace.' else 'Todavía no acepta el correo que le llegó a ${i.email}.',
              '${expiresText(i.expiresAt)}.',
              if (i.invitedByName.isNotEmpty) 'La invitó ${i.invitedByName}.',
            ].join(' '),
            size: 14.5,
          ),
          const SizedBox(height: 20),
          if (i.byLink) ...[
            WhatsappButton(
              key: const Key('pending-invite-whatsapp'),
              label: 'Reenviar por WhatsApp',
              onTap: () => pick(_InviteAction.whatsapp),
            ),
            const SizedBox(height: 6),
            Center(
              child: TextButton.icon(
                key: const Key('pending-invite-copy'),
                onPressed: () => pick(_InviteAction.copy),
                style: TextButton.styleFrom(minimumSize: const Size(48, 48), foregroundColor: g.foreground),
                icon: const Icon(Icons.link_rounded),
                label: const Text('Copiar un enlace nuevo', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
            ),
            Muted('Al reenviarla, el enlace anterior deja de servir y tiene 7 días más.', size: 13.5, align: TextAlign.center),
          ] else ...[
            BrandButton(
              key: const Key('pending-invite-email'),
              label: 'Reenviar el correo',
              icon: Icons.mail_outline_rounded,
              onTap: () => pick(_InviteAction.email),
            ),
            const SizedBox(height: 8),
            Muted('Le llega otra vez, con 7 días más para aceptar.', size: 13.5, align: TextAlign.center),
          ],
          const SizedBox(height: 10),
          Center(
            child: TextButton(
              key: const Key('pending-invite-cancel'),
              onPressed: () => pick(_InviteAction.cancel),
              style: TextButton.styleFrom(minimumSize: const Size(48, 48), foregroundColor: const Color(0xffdc2626)),
              child: Text(
                'Cancelar la invitación de $first',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
