import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart' show RcFont;
import '../../data/repositories.dart' show LinkInvitation;
import '../../state/services.dart';
import '../../state/session.dart';
import '../auth/auth_screens.dart' show AuthField;
import '../common.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import 'pending_invites.dart' show pendingClientInvitesProvider;

/// El verde del botón de WhatsApp (con letra blanca llega a 5:1).
const _whatsappGreen = Color(0xff15803d);

/// "Invitar cliente": nombre y WhatsApp, el mensaje que le llegará y enviarlo por WhatsApp o copiar
/// el enlace. La invitación se crea en la API al enviar o copiar (una sola vez por nombre y número).
Future<void> showInviteClient(BuildContext context) =>
    showGlassSheet<void>(context, barrierLabel: 'Cerrar invitación', builder: (_) => const InviteClientSheet());

/// El número tal como lo pide wa.me: solo dígitos y con el código del país (Perú si no lo trae).
String? whatsappNumber(String phone) {
  final digits = phone.replaceAll(RegExp(r'[^0-9]'), '');
  if (digits.isEmpty) return null;
  if (phone.trim().startsWith('+') || digits.length > 9) return digits;
  return '51$digits';
}

class InviteClientSheet extends ConsumerStatefulWidget {
  const InviteClientSheet({super.key});

  @override
  ConsumerState<InviteClientSheet> createState() => _InviteClientSheetState();
}

class _InviteClientSheetState extends ConsumerState<InviteClientSheet> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  String? _nameError;
  String? _phoneError;
  bool _busy = false;

  /// La invitación ya creada y con qué datos (si cambian, se crea otra).
  LinkInvitation? _created;
  String _createdFor = '';

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    super.dispose();
  }

  String get _key => '${_name.text.trim()}|${_phone.text.trim()}';

  /// El mensaje mientras se escribe (la API arma el mismo al crearla).
  String _preview() {
    final s = ref.read(sessionProvider);
    final me = (s.me?.user.name ?? '').split(' ').first;
    final org = s.active?.org.name ?? '';
    final first = _name.text.trim().split(' ').first;
    return 'Hola ${first.isEmpty ? '…' : first}, soy $me de $org. Te armé un espacio en Rutina Club para tus '
        'rutinas y tu dieta. Entra aquí y responde 7 preguntas cortas:';
  }

  Future<LinkInvitation?> _create() async {
    final name = _name.text.trim();
    final phone = _phone.text.trim();
    setState(() {
      _nameError = name.length < 2 ? 'Escribe su nombre.' : null;
      _phoneError = phone.isNotEmpty && !RegExp(r'^\+?[0-9 ()-]{6,}$').hasMatch(phone) ? 'Revisa el número.' : null;
    });
    if (_nameError != null || _phoneError != null) {
      HapticFeedback.heavyImpact();
      return null;
    }
    if (_created != null && _createdFor == _key) return _created;
    setState(() => _busy = true);
    try {
      final created = await ref.read(servicesProvider).account.createLinkInvitation(name: name, phone: phone.isEmpty ? null : phone);
      _created = created;
      _createdFor = _key;
      // Aparece entre las sin aceptar de Clientes, se haya abierto desde donde se haya abierto.
      ref.invalidate(pendingClientInvitesProvider);
      return created;
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message, error: true);
      return null;
    } catch (_) {
      if (mounted) showToast(context, 'No se pudo crear la invitación. Revisa tu conexión.', error: true);
      return null;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendWhatsapp() async {
    final inv = await _create();
    if (inv == null || !mounted) return;
    final number = whatsappNumber(_phone.text);
    final uri = Uri.parse('https://wa.me/${number ?? ''}?text=${Uri.encodeComponent(inv.whatsappText)}');
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!mounted) return;
    if (!ok) {
      await Clipboard.setData(ClipboardData(text: inv.whatsappText));
      if (mounted) showToast(context, 'No se abrió WhatsApp: copiamos el mensaje.');
      return;
    }
    Navigator.of(context).pop();
  }

  Future<void> _copy() async {
    final inv = await _create();
    if (inv == null || !mounted) return;
    await Clipboard.setData(ClipboardData(text: inv.link));
    if (mounted) showToast(context, 'Enlace copiado.');
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final created = _created != null && _createdFor == _key ? _created : null;
    return SingleChildScrollView(
      key: const Key('invite-sheet'),
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(header: true, child: Text('Invitar cliente', style: RcFont.title(28, color: g.foreground))),
          const SizedBox(height: 16),
          AuthField(
            fieldKey: const Key('invite-name'),
            autofocus: true,
            controller: _name,
            label: 'Nombre',
            icon: Icons.person_outline_rounded,
            textCapitalization: TextCapitalization.words,
            error: _nameError,
            onChanged: (_) => setState(() => _nameError = null),
          ),
          const SizedBox(height: 12),
          AuthField(
            fieldKey: const Key('invite-phone'),
            controller: _phone,
            label: 'WhatsApp (opcional)',
            icon: Icons.phone_iphone_rounded,
            keyboardType: TextInputType.phone,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.telephoneNumber],
            error: _phoneError,
            onChanged: (_) => setState(() => _phoneError = null),
          ),
          const SizedBox(height: 18),
          Padding(
            padding: const EdgeInsets.only(left: 4, bottom: 8),
            child: Text(
              'LE LLEGARÁ',
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, letterSpacing: 1.1, color: g.mutedForeground),
            ),
          ),
          Container(
            key: const Key('invite-preview'),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: b.dark ? const Color(0xff12261b) : const Color(0xffe8f3ec),
              borderRadius: BorderRadius.circular(22),
            ),
            child: Container(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
              decoration: BoxDecoration(color: g.card, borderRadius: BorderRadius.circular(16)),
              child: Text.rich(
                TextSpan(
                  children: [
                    TextSpan(text: created == null ? '${_preview()} ' : created.whatsappText.replaceAll(created.link, '')),
                    TextSpan(
                      text: created == null ? 'rutinaclub.com/i/…' : created.link.replaceFirst(RegExp(r'^https?://'), ''),
                      style: TextStyle(color: b.dark ? const Color(0xff7cb7ff) : const Color(0xff1d5fbf), fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
                style: TextStyle(fontSize: 15, height: 1.45, color: g.foreground),
              ),
            ),
          ),
          const SizedBox(height: 18),
          WhatsappButton(key: const Key('invite-whatsapp'), label: 'Enviar por WhatsApp', busy: _busy, onTap: _sendWhatsapp),
          const SizedBox(height: 6),
          Center(
            child: TextButton.icon(
              key: const Key('invite-copy'),
              onPressed: _busy ? null : _copy,
              style: TextButton.styleFrom(minimumSize: const Size(48, 48), foregroundColor: g.foreground),
              icon: const Icon(Icons.link_rounded),
              label: const Text('Copiar enlace', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            ),
          ),
          Muted(
            'Responde su ficha al entrar. El enlace vence en 7 días.',
            size: 13.5,
            align: TextAlign.center,
          ),
        ],
      ),
    );
  }
}

/// El botón verde de WhatsApp (con letra blanca llega a 5:1).
class WhatsappButton extends StatelessWidget {
  const WhatsappButton({super.key, required this.label, required this.onTap, this.busy = false});
  final String label;
  final VoidCallback onTap;
  final bool busy;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label,
    onTap: busy ? null : onTap,
    excludeSemantics: true,
    child: Material(
      color: _whatsappGreen,
      borderRadius: BorderRadius.circular(28),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: busy ? null : onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: SizedBox(
            height: 56,
            child: Center(
              child: busy
                  ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white))
                  : Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.chat_rounded, color: Colors.white, size: 22),
                        const SizedBox(width: 10),
                        Flexible(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              label,
                              maxLines: 1,
                              style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                      ],
                    ),
            ),
          ),
        ),
      ),
    ),
  );
}
