import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../models/org.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';

/// El id de una invitación desde el enlace (`.../invitacion/<id>`) o el código pegado.
String? invitationIdFrom(String text) {
  final t = text.trim();
  if (t.isEmpty) return null;
  final uri = Uri.tryParse(t);
  if (uri != null && uri.hasScheme && uri.pathSegments.isNotEmpty) {
    final i = uri.pathSegments.indexOf('invitacion');
    final id = i >= 0 && i + 1 < uri.pathSegments.length ? uri.pathSegments[i + 1] : uri.pathSegments.last;
    return id.isEmpty ? null : id;
  }
  final m = RegExp(r'invitacion/([^/?#\s]+)').firstMatch(t);
  if (m != null) return m.group(1);
  return RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(t) ? t : null;
}

class _AuthScaffold extends StatelessWidget {
  const _AuthScaffold({required this.title, required this.subtitle, required this.children, this.back = false});
  final String title;
  final String subtitle;
  final List<Widget> children;
  final bool back;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: back ? AppBar() : null,
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(24, 32, 24, 24),
            children: [
              if (!back) ...[
                Row(
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(color: context.brand.fill, borderRadius: BorderRadius.circular(12)),
                      child: Icon(Icons.fitness_center_rounded, color: context.brand.fillForeground, size: 22),
                    ),
                    const SizedBox(width: 10),
                    const Text('easyGym', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                  ],
                ),
                const SizedBox(height: 32),
              ],
              Text(title, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, letterSpacing: -0.5)),
              const SizedBox(height: 6),
              Muted(subtitle, size: 15),
              const SizedBox(height: 24),
              ...children,
            ],
          ),
        ),
      );
}

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key, this.invitationId, this.email});
  final String? invitationId;
  final String? email;

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  late final _email = TextEditingController(text: widget.email);
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _submit() async {
    if (_email.text.trim().isEmpty || _password.text.isEmpty) {
      if (mounted) setState(() => _error = 'Escribe tu correo y tu contraseña.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final session = ref.read(sessionProvider.notifier);
      await session.signIn(_email.text, _password.text);
      if (widget.invitationId != null) await session.acceptInvitation(widget.invitationId!);
    } catch (e) {
      final err = ApiException.from(e);
      if (mounted) setState(() => _error = err.status == 401 ? 'Correo o contraseña incorrectos.' : err.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => _AuthScaffold(
        title: 'Entrar',
        subtitle: widget.invitationId != null
            ? 'Entra con tu cuenta para aceptar la invitación.'
            : 'Tu rutina, tu dieta y tu avance en un solo lugar.',
        back: widget.invitationId != null,
        children: [
          TextField(
            key: const Key('login-email'),
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            autofillHints: const [AutofillHints.email],
            decoration: const InputDecoration(labelText: 'Correo'),
          ),
          const SizedBox(height: 12),
          TextField(
            key: const Key('login-password'),
            controller: _password,
            obscureText: true,
            autofillHints: const [AutofillHints.password],
            decoration: const InputDecoration(labelText: 'Contraseña'),
            onSubmitted: (_) => _submit(),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
          ],
          const SizedBox(height: 20),
          FilledButton(
            key: const Key('login-submit'),
            onPressed: _busy ? null : _submit,
            child: _busy ? const _Spinner() : const Text('Entrar'),
          ),
          const SizedBox(height: 12),
          if (widget.invitationId == null) ...[
            OutlinedButton(
              onPressed: () => context.push('/crear-cuenta'),
              child: const Text('Crear cuenta'),
            ),
            const SizedBox(height: 4),
            TextButton(
              onPressed: () => context.push('/invitacion'),
              child: const Text('Tengo una invitación'),
            ),
          ],
        ],
      );
}

class SignUpScreen extends ConsumerStatefulWidget {
  const SignUpScreen({super.key, this.invitationId, this.email});
  final String? invitationId;
  final String? email;

  @override
  ConsumerState<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends ConsumerState<SignUpScreen> {
  final _name = TextEditingController();
  late final _email = TextEditingController(text: widget.email);
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _submit() async {
    if (_name.text.trim().isEmpty || _email.text.trim().isEmpty) {
      if (mounted) setState(() => _error = 'Escribe tu nombre y tu correo.');
      return;
    }
    if (_password.text.length < 8) {
      if (mounted) setState(() => _error = 'La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final session = ref.read(sessionProvider.notifier);
      await session.signUp(_name.text, _email.text, _password.text);
      if (widget.invitationId != null) await session.acceptInvitation(widget.invitationId!);
    } catch (e) {
      if (mounted) setState(() => _error = ApiException.from(e).message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => _AuthScaffold(
        title: 'Crear cuenta',
        subtitle: widget.invitationId != null
            ? 'Crea tu cuenta con el correo de la invitación.'
            : 'Luego tu gym o tu entrenador te invita y verás tu plan.',
        back: true,
        children: [
          TextField(
            controller: _name,
            textCapitalization: TextCapitalization.words,
            autofillHints: const [AutofillHints.name],
            decoration: const InputDecoration(labelText: 'Nombre y apellido'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _email,
            readOnly: widget.email != null,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'Correo'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _password,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Contraseña', helperText: 'Al menos 8 caracteres'),
            onSubmitted: (_) => _submit(),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
          ],
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _submit, child: _busy ? const _Spinner() : const Text('Crear cuenta')),
        ],
      );
}

/// Pegar el enlace o el código de la invitación, ver de quién es y aceptarla.
class InvitationScreen extends ConsumerStatefulWidget {
  const InvitationScreen({super.key, this.initial});
  final String? initial;

  @override
  ConsumerState<InvitationScreen> createState() => _InvitationScreenState();
}

class _InvitationScreenState extends ConsumerState<InvitationScreen> {
  late final _code = TextEditingController(text: widget.initial);
  PublicInvitation? _inv;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if ((widget.initial ?? '').isNotEmpty) WidgetsBinding.instance.addPostFrameCallback((_) => _look());
  }

  Future<void> _look() async {
    final id = invitationIdFrom(_code.text);
    if (id == null) {
      if (mounted) setState(() => _error = 'Pega el enlace o el código que te enviaron.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _inv = null;
    });
    try {
      final inv = await ref.read(servicesProvider).account.invitation(id);
      setState(() => _inv = inv);
    } catch (e) {
      final err = ApiException.from(e);
      if (mounted) setState(() => _error = err.status == 404 ? 'No encontramos esa invitación. Revisa el enlace.' : err.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _accept() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(sessionProvider.notifier).acceptInvitation(_inv!.id);
      if (mounted) context.go('/hoy');
    } catch (e) {
      if (mounted) setState(() => _error = ApiException.from(e).message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final signedIn = ref.watch(sessionProvider).status == SessionStatus.ready;
    final inv = _inv;
    return _AuthScaffold(
      title: 'Aceptar invitación',
      subtitle: 'Pega el enlace o el código que te envió tu gym o tu entrenador.',
      back: true,
      children: [
        TextField(
          key: const Key('invitation-code'),
          controller: _code,
          decoration: const InputDecoration(labelText: 'Enlace o código'),
          onSubmitted: (_) => _look(),
        ),
        const SizedBox(height: 12),
        OutlinedButton(onPressed: _busy ? null : _look, child: const Text('Buscar invitación')),
        if (_error != null) ...[
          const SizedBox(height: 12),
          Notice(text: _error!, kind: NoticeKind.danger, icon: Icons.error_outline_rounded),
        ],
        if (inv != null) ...[
          const SizedBox(height: 20),
          Panel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(inv.orgName, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Muted('Para ${inv.email}'),
                const SizedBox(height: 12),
                if (inv.status != 'pending')
                  Notice(
                    text: switch (inv.status) {
                      'accepted' => 'Esta invitación ya fue aceptada.',
                      'expired' => 'Esta invitación venció. Pide una nueva.',
                      _ => 'Esta invitación fue anulada.',
                    },
                  )
                else if (inv.role != Role.client)
                  const Notice(text: 'Esta invitación es para el equipo: acéptala desde el panel web.')
                else if (signedIn)
                  FilledButton(onPressed: _busy ? null : _accept, child: const Text('Aceptar'))
                else ...[
                  FilledButton(
                    onPressed: () => context.push('/crear-cuenta', extra: (id: inv.id, email: inv.email)),
                    child: const Text('Crear cuenta y aceptar'),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: () => context.push('/entrar-invitacion', extra: (id: inv.id, email: inv.email)),
                    child: const Text('Ya tengo cuenta'),
                  ),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _Spinner extends StatelessWidget {
  const _Spinner();

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 20,
        height: 20,
        child: CircularProgressIndicator(strokeWidth: 2.4, color: context.brand.fillForeground),
      );
}
