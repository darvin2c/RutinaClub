import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../models/org.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../fx/brand_fx.dart';
import '../fx/confetti.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../common.dart';
import '../shell.dart' show OrgAvatar;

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

final _emailRe = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$');

/// La cuenta ya existe (el servidor lo dice en `reason`; Better Auth directo, en `code`).
bool accountTaken(Object error) {
  final e = ApiException.from(error);
  return (e.reason ?? e.code).startsWith('USER_ALREADY_EXISTS');
}

/// Lo que dice el servidor de cuentas (ya viene en español), con algunos casos más cortos.
String authMessage(Object error) {
  final e = ApiException.from(error);
  if (e.offline) return e.message;
  if (accountTaken(e)) return 'Ya hay una cuenta con ese correo.';
  if (e.status == 429) return 'Demasiados intentos. Espera un minuto y vuelve a probar.';
  return switch (e.reason ?? e.code) {
    'INVALID_EMAIL_OR_PASSWORD' || 'INVALID_PASSWORD' || 'USER_NOT_FOUND' => 'Correo o contraseña incorrectos.',
    _ => e.status == 401 ? 'Correo o contraseña incorrectos.' : e.message,
  };
}

// ── Estructura común ──────────────────────────────────────────────────────

/// La marca de Rutina Club: el mismo bloque que respira en la carga, que vuela hasta aquí.
class _Mark extends StatelessWidget {
  const _Mark();
  static const double size = 72;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Hero(
      tag: 'app-mark',
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          gradient: b.heroGradient,
          borderRadius: BorderRadius.circular(size * 0.31),
          boxShadow: [BoxShadow(color: b.glow, blurRadius: 22, offset: const Offset(0, 9))],
        ),
        child: Icon(Icons.fitness_center_rounded, color: b.fillForeground, size: size * 0.48),
      ),
    );
  }
}

/// Fondo de la marca, título grande y el contenido entrando en cascada. Tocar fuera cierra el
/// teclado. Con [brand] toda la pantalla toma la marca de la organización que invita.
class FormScaffold extends StatelessWidget {
  const FormScaffold({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
    this.back = false,
    this.mark = false,
    this.header,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;
  final bool back;
  final bool mark;
  final Widget? header;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final top = <Widget>[
      if (mark) ...[const Center(child: _Mark()), const SizedBox(height: 26)],
      ?header,
      Text(
        title,
        textAlign: mark ? TextAlign.center : TextAlign.start,
        style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w800, letterSpacing: -1.2, height: 1.12),
      ),
      const SizedBox(height: 8),
      Text(
        subtitle,
        textAlign: mark ? TextAlign.center : TextAlign.start,
        style: TextStyle(fontSize: 15.5, height: 1.4, fontWeight: FontWeight.w500, color: b.grays.mutedForeground),
      ),
      const SizedBox(height: 26),
    ];
    final all = [...top, ...children];
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: b.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: b.grays.canvas,
        body: BrandBackdrop(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            // Solo para cerrar el teclado: si no, TalkBack ve la pantalla entera como un botón.
            excludeFromSemantics: true,
            onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
            child: SafeArea(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (back)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 0),
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: RoundIconButton(
                          icon: Icons.arrow_back_rounded,
                          tooltip: 'Volver',
                          onTap: () => context.canPop() ? context.pop() : context.go('/entrar'),
                        ),
                      ),
                    ),
                  Expanded(
                    // Sin barra arriba, un aviso (p. ej. "Tu cuenta se eliminó") tendría que tapar
                    // el logo: el contenido baja lo que ocupa su franja y sube cuando se va.
                    child: ValueListenableBuilder<double>(
                      valueListenable: back ? const AlwaysStoppedAnimation<double>(0) : toastLane,
                      builder: (context, lane, list) => Padding(
                        padding: EdgeInsets.only(top: math.max(0, lane - (back ? 14 : 44))),
                        child: list,
                      ),
                      child: ListView(
                        key: const Key('form-list'),
                        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                        padding: EdgeInsets.fromLTRB(22, back ? 14 : 44, 22, 28),
                        // Cascada solo en Entrar (llega desde la carga). Las demás aparecen con la
                        // transición, que cruza las dos pantallas: ocultarlas dejaba un cuadro vacío.
                        children: mark
                            ? [for (var i = 0; i < all.length; i++) Entrance(index: math.min(i, 8), child: all[i])]
                            : all,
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

/// Campo de la app: ícono que se enciende con el foco, borde de la marca con halo, error debajo
/// que entra deslizándose, y ojo para mostrar la contraseña.
class AuthField extends StatefulWidget {
  const AuthField({
    super.key,
    required this.controller,
    required this.label,
    required this.icon,
    this.fieldKey,
    this.error,
    this.helper,
    this.password = false,
    this.readOnly = false,
    this.keyboardType,
    this.textInputAction = TextInputAction.next,
    this.autofillHints,
    this.textCapitalization = TextCapitalization.none,
    this.onSubmitted,
    this.onChanged,
    this.trailing,
    this.below,
  });

  final TextEditingController controller;
  final String label;
  final IconData icon;
  final Key? fieldKey;
  final String? error;
  final String? helper;
  final bool password;
  final bool readOnly;
  final TextInputType? keyboardType;
  final TextInputAction textInputAction;
  final Iterable<String>? autofillHints;
  final TextCapitalization textCapitalization;
  final ValueChanged<String>? onSubmitted;
  final ValueChanged<String>? onChanged;
  final Widget? trailing;

  /// Algo propio bajo el campo (el medidor de la contraseña).
  final Widget? below;

  @override
  State<AuthField> createState() => _AuthFieldState();
}

class _AuthFieldState extends State<AuthField> {
  final _focus = FocusNode();
  late bool _hidden = widget.password;

  @override
  void initState() {
    super.initState();
    _focus.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final focused = _focus.hasFocus;
    final error = widget.error;
    final danger = b.dark ? const Color(0xffff7a7a) : StatusColors.danger;
    final accent = error != null ? danger : (focused ? b.fill : g.mutedForeground);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          decoration: BoxDecoration(
            color: widget.readOnly ? g.secondary.withValues(alpha: 0.6) : g.card,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(
              color: error != null ? danger : (focused ? b.fill : (b.dark ? Colors.white.withValues(alpha: 0.08) : g.input)),
              width: focused || error != null ? 2 : 1,
            ),
            boxShadow: focused
                ? [BoxShadow(color: b.glow.withValues(alpha: 0.35), blurRadius: 16, offset: const Offset(0, 6))]
                : null,
          ),
          child: Row(
            children: [
              Padding(
                padding: const EdgeInsets.only(left: 14, right: 4),
                child: TweenAnimationBuilder<Color?>(
                  tween: ColorTween(end: accent),
                  duration: const Duration(milliseconds: 220),
                  builder: (_, c, _) => Icon(widget.icon, size: 21, color: c),
                ),
              ),
              Expanded(
                child: TextField(
                  key: widget.fieldKey,
                  controller: widget.controller,
                  focusNode: _focus,
                  readOnly: widget.readOnly,
                  obscureText: _hidden,
                  enableSuggestions: !widget.password,
                  autocorrect: false,
                  keyboardType: widget.keyboardType,
                  textInputAction: widget.textInputAction,
                  autofillHints: widget.autofillHints,
                  textCapitalization: widget.textCapitalization,
                  onSubmitted: widget.onSubmitted,
                  onChanged: widget.onChanged,
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    color: widget.readOnly ? g.mutedForeground : g.foreground,
                  ),
                  decoration: InputDecoration(
                    labelText: widget.label,
                    filled: false,
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    errorBorder: InputBorder.none,
                    contentPadding: const EdgeInsets.fromLTRB(8, 10, 8, 10),
                    floatingLabelStyle: TextStyle(color: accent, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              if (widget.readOnly)
                Padding(
                  padding: const EdgeInsets.only(right: 16),
                  child: Icon(Icons.lock_rounded, size: 18, color: g.mutedForeground),
                )
              else if (widget.password)
                IconButton(
                  tooltip: _hidden ? 'Mostrar contraseña' : 'Ocultar contraseña',
                  onPressed: () {
                    HapticFeedback.selectionClick();
                    setState(() => _hidden = !_hidden);
                  },
                  icon: AnimatedSwitcher(
                    duration: const Duration(milliseconds: 200),
                    transitionBuilder: (c, a) => ScaleTransition(
                      scale: a,
                      child: FadeTransition(opacity: a, child: c),
                    ),
                    child: Icon(
                      _hidden ? Icons.visibility_rounded : Icons.visibility_off_rounded,
                      key: ValueKey(_hidden),
                      size: 21,
                      color: g.mutedForeground,
                    ),
                  ),
                )
              else if (widget.trailing != null)
                Padding(padding: const EdgeInsets.only(right: 8), child: widget.trailing)
              else
                const SizedBox(width: 12),
            ],
          ),
        ),
        ?widget.below,
        AnimatedSize(
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: error != null
              ? Padding(
                  key: ValueKey(error),
                  padding: const EdgeInsets.fromLTRB(6, 8, 6, 0),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(Icons.error_rounded, size: 16, color: danger),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          error,
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: danger),
                        ),
                      ),
                    ],
                  ),
                )
              : widget.helper != null
              ? Padding(
                  padding: const EdgeInsets.fromLTRB(8, 7, 8, 0),
                  child: Text(
                    widget.helper!,
                    style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: g.mutedForeground),
                  ),
                )
              : const SizedBox(width: double.infinity),
        ),
      ],
    );
  }
}

/// Sacude su contenido cada vez que cambia [trigger] (un "no" con el cuerpo, como iOS).
class Shake extends StatefulWidget {
  const Shake({super.key, required this.trigger, required this.child});
  final int trigger;
  final Widget child;

  @override
  State<Shake> createState() => _ShakeState();
}

class _ShakeState extends State<Shake> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 480));

  @override
  void didUpdateWidget(Shake old) {
    super.didUpdateWidget(old);
    if (old.trigger != widget.trigger && !Motion.reduced(context)) _c.forward(from: 0);
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _c,
    builder: (_, child) {
      final t = _c.value;
      return Transform.translate(offset: Offset(math.sin(t * math.pi * 6) * 11 * (1 - t), 0), child: child);
    },
    child: widget.child,
  );
}

/// Aviso de error del formulario (lo que respondió el servidor), con acción opcional.
class FormError extends StatelessWidget {
  const FormError({super.key, required this.text, this.action, this.onAction});
  final String text;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final danger = b.dark ? const Color(0xffff7a7a) : StatusColors.danger;
    return Container(
      key: const Key('auth-error'),
      margin: const EdgeInsets.only(top: 14),
      padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
      decoration: BoxDecoration(
        color: danger.withValues(alpha: b.dark ? 0.16 : 0.09),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [
          Icon(Icons.error_rounded, color: danger, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: danger),
            ),
          ),
          if (action != null)
            TextButton(
              onPressed: onAction,
              style: TextButton.styleFrom(foregroundColor: danger, visualDensity: VisualDensity.compact),
              child: Text(action!, style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
        ],
      ),
    );
  }
}

/// Cabecera de las pantallas que vienen de una invitación: con quién te vas a unir.
class _InviteBanner extends StatelessWidget {
  const _InviteBanner({required this.invitation});
  final PublicInvitation invitation;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Padding(
      padding: const EdgeInsets.only(bottom: 20),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(3),
            decoration: BoxDecoration(
              gradient: b.heroGradient,
              shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: b.glow, blurRadius: 14, offset: const Offset(0, 5))],
            ),
            child: OrgAvatar(org: invitation.org, size: 40),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'INVITACIÓN',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.3,
                    color: b.grays.mutedForeground,
                  ),
                ),
                Text(
                  invitation.orgName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ── Entrar ────────────────────────────────────────────────────────────────

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key, this.invitation, this.email});
  final PublicInvitation? invitation;
  final String? email;

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  late final _email = TextEditingController(text: widget.invitation?.email ?? widget.email);
  final _password = TextEditingController();
  bool _busy = false;
  String? _emailError;
  String? _passwordError;
  String? _error;
  int _shake = 0;

  @override
  void didUpdateWidget(LoginScreen old) {
    super.didUpdateWidget(old);
    // Volver desde "ya hay una cuenta con ese correo": la misma pantalla recibe el correo.
    final email = widget.email;
    if (email != null && email.isNotEmpty && email != old.email) {
      _email.text = email;
      _password.clear();
      _error = null;
    }
  }

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _fail() {
    HapticFeedback.heavyImpact();
    setState(() => _shake++);
  }

  Future<void> _submit() async {
    final email = _email.text.trim();
    setState(() {
      _error = null;
      _emailError = email.isEmpty ? 'Escribe tu correo.' : (_emailRe.hasMatch(email) ? null : 'Ese correo no parece válido.');
      _passwordError = _password.text.isEmpty ? 'Escribe tu contraseña.' : null;
    });
    if (_emailError != null || _passwordError != null) return _fail();
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _busy = true);
    try {
      await ref.read(sessionProvider.notifier).signIn(email, _password.text, invitationId: widget.invitation?.id);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = authMessage(e));
      _fail();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final inv = widget.invitation;
    final b = context.brand;
    return FormScaffold(
      title: inv != null ? 'Entra para unirte' : 'Entrar',
      subtitle: inv != null
          ? 'Con tu cuenta de Rutina Club, y ${inv.orgName} queda en tu app.'
          : 'Tu rutina, tu dieta y tu avance en un solo lugar.',
      back: inv != null,
      mark: inv == null,
      header: inv != null ? _InviteBanner(invitation: inv) : null,
      children: [
        Shake(
          trigger: _shake,
          child: AutofillGroup(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AuthField(
                  fieldKey: const Key('login-email'),
                  controller: _email,
                  label: 'Correo',
                  icon: Icons.alternate_email_rounded,
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.email],
                  error: _emailError,
                  onChanged: (_) => setState(() => _emailError = null),
                ),
                const SizedBox(height: 12),
                AuthField(
                  fieldKey: const Key('login-password'),
                  controller: _password,
                  label: 'Contraseña',
                  icon: Icons.lock_outline_rounded,
                  password: true,
                  textInputAction: TextInputAction.done,
                  autofillHints: const [AutofillHints.password],
                  error: _passwordError,
                  onChanged: (_) => setState(() => _passwordError = null),
                  onSubmitted: (_) => _submit(),
                ),
                AnimatedSize(
                  duration: const Duration(milliseconds: 260),
                  curve: Curves.easeOutCubic,
                  child: _error != null ? FormError(text: _error!) : const SizedBox(width: double.infinity),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 22),
        BrandButton(
          key: const Key('login-submit'),
          label: inv != null ? 'Entrar y unirme' : 'Entrar',
          busy: _busy,
          onTap: _submit,
        ),
        if (inv == null) ...[
          const SizedBox(height: 34),
          Row(
            children: [
              Expanded(child: Divider(color: b.grays.border)),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Text(
                  '¿Primera vez?',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: b.grays.mutedForeground),
                ),
              ),
              Expanded(child: Divider(color: b.grays.border)),
            ],
          ),
          const SizedBox(height: 16),
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: _Choice(
                    key: const Key('go-invitation'),
                    icon: Icons.mark_email_unread_rounded,
                    title: 'Tengo una invitación',
                    text: 'De mi gym o mi entrenador',
                    onTap: () => context.push('/invitacion'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: _Choice(
                    key: const Key('go-signup'),
                    icon: Icons.person_add_alt_1_rounded,
                    title: 'Crear cuenta',
                    text: 'Y luego te invitan',
                    onTap: () => context.push('/crear-cuenta'),
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

/// Opción secundaria en tarjeta: ícono en burbuja, título y una línea.
class _Choice extends StatelessWidget {
  const _Choice({super.key, required this.icon, required this.title, required this.text, required this.onTap});
  final IconData icon;
  final String title;
  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      button: true,
      label: '$title. $text',
      excludeSemantics: true,
      child: Pressable(
        onTap: onTap,
        child: Surface(
          radius: 22,
          padding: const EdgeInsets.fromLTRB(14, 14, 12, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(13)),
                child: Icon(icon, color: b.softForeground, size: 21),
              ),
              const SizedBox(height: 12),
              Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, height: 1.2)),
              const SizedBox(height: 3),
              Text(
                text,
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: b.grays.mutedForeground),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ── Crear cuenta ──────────────────────────────────────────────────────────

/// 0 muy corta, 1 aceptable, 2 buena, 3 fuerte.
int passwordScore(String p) {
  if (p.length < 8) return 0;
  var kinds = 0;
  if (RegExp('[a-z]').hasMatch(p)) kinds++;
  if (RegExp('[A-Z]').hasMatch(p)) kinds++;
  if (RegExp(r'\d').hasMatch(p)) kinds++;
  if (RegExp(r'[^A-Za-z0-9]').hasMatch(p)) kinds++;
  if (p.length >= 12 && kinds >= 3) return 3;
  if (p.length >= 10 && kinds >= 2 || kinds >= 3) return 2;
  return 1;
}

class PasswordStrength extends StatelessWidget {
  const PasswordStrength({super.key, required this.password});
  final String password;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final score = passwordScore(password);
    final colors = [
      b.dark ? const Color(0xffff7a7a) : StatusColors.danger,
      const Color(0xfff59e0b),
      b.fill,
      const Color(0xff10b981),
    ];
    final label = password.isEmpty
        ? 'Al menos 8 caracteres'
        : switch (score) {
            0 => 'Muy corta: faltan ${8 - password.length}',
            1 => 'Aceptable',
            2 => 'Buena',
            _ => 'Fuerte',
          };
    final c = password.isEmpty ? g.mutedForeground : colors[score];
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 10, 4, 0),
      child: Row(
        children: [
          for (var i = 0; i < 4; i++) ...[
            Expanded(
              child: Container(
                height: 5,
                decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(3)),
                alignment: Alignment.centerLeft,
                child: AnimatedFractionallySizedBox(
                  duration: const Duration(milliseconds: 420),
                  curve: Motion.bouncyCurve,
                  widthFactor: password.isNotEmpty && (i <= score) ? 1 : 0,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 300),
                    decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(3)),
                  ),
                ),
              ),
            ),
            if (i < 3) const SizedBox(width: 5),
          ],
          const SizedBox(width: 12),
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 200),
            child: Text(
              label,
              key: ValueKey(label),
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: c),
            ),
          ),
        ],
      ),
    );
  }
}

class SignUpScreen extends ConsumerStatefulWidget {
  const SignUpScreen({super.key, this.invitation});
  final PublicInvitation? invitation;

  @override
  ConsumerState<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends ConsumerState<SignUpScreen> {
  final _name = TextEditingController();
  late final _email = TextEditingController(text: widget.invitation?.email);
  final _password = TextEditingController();
  bool _busy = false;
  String? _nameError;
  String? _emailError;
  String? _passwordError;
  String? _error;
  bool _taken = false;
  int _shake = 0;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _fail() {
    HapticFeedback.heavyImpact();
    setState(() => _shake++);
  }

  Future<void> _submit() async {
    final email = _email.text.trim();
    setState(() {
      _error = null;
      _taken = false;
      _nameError = _name.text.trim().length < 2 ? 'Escribe tu nombre.' : null;
      _emailError = email.isEmpty ? 'Escribe tu correo.' : (_emailRe.hasMatch(email) ? null : 'Ese correo no parece válido.');
      _passwordError = _password.text.length < 8 ? 'Usa al menos 8 caracteres.' : null;
    });
    if (_nameError != null || _emailError != null || _passwordError != null) return _fail();
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _busy = true);
    try {
      await ref
          .read(sessionProvider.notifier)
          .signUp(_name.text.trim(), email, _password.text, invitationId: widget.invitation?.id);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = authMessage(e);
        _taken = accountTaken(e);
      });
      _fail();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toLogin() {
    final inv = widget.invitation;
    if (inv != null) {
      context.pushReplacement('/entrar-invitacion', extra: inv);
    } else {
      context.go('/entrar', extra: _email.text.trim());
    }
  }

  @override
  Widget build(BuildContext context) {
    final inv = widget.invitation;
    return FormScaffold(
      title: 'Crear cuenta',
      subtitle: inv != null
          ? 'Con el correo de la invitación. Al terminar entras directo a ${inv.orgName}.'
          : 'Después tu gym o tu entrenador te invita y ves tu plan.',
      back: true,
      header: inv != null ? _InviteBanner(invitation: inv) : null,
      children: [
        Shake(
          trigger: _shake,
          child: AutofillGroup(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AuthField(
                  fieldKey: const Key('signup-name'),
                  controller: _name,
                  label: 'Nombre y apellido',
                  icon: Icons.person_outline_rounded,
                  textCapitalization: TextCapitalization.words,
                  autofillHints: const [AutofillHints.name],
                  error: _nameError,
                  onChanged: (_) => setState(() => _nameError = null),
                ),
                const SizedBox(height: 12),
                AuthField(
                  fieldKey: const Key('signup-email'),
                  controller: _email,
                  label: 'Correo',
                  icon: Icons.alternate_email_rounded,
                  readOnly: inv != null,
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.email],
                  error: _emailError,
                  helper: inv != null ? 'Es el correo al que llegó la invitación.' : null,
                  onChanged: (_) => setState(() => _emailError = null),
                ),
                const SizedBox(height: 12),
                AuthField(
                  fieldKey: const Key('signup-password'),
                  controller: _password,
                  label: 'Contraseña',
                  icon: Icons.lock_outline_rounded,
                  password: true,
                  textInputAction: TextInputAction.done,
                  autofillHints: const [AutofillHints.newPassword],
                  error: _passwordError,
                  below: PasswordStrength(password: _password.text),
                  onChanged: (_) => setState(() => _passwordError = null),
                  onSubmitted: (_) => _submit(),
                ),
                AnimatedSize(
                  duration: const Duration(milliseconds: 260),
                  curve: Curves.easeOutCubic,
                  child: _error != null
                      ? FormError(text: _error!, action: _taken ? 'Entrar' : null, onAction: _toLogin)
                      : const SizedBox(width: double.infinity),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 22),
        BrandButton(
          key: const Key('signup-submit'),
          label: inv != null ? 'Crear cuenta y unirme' : 'Crear cuenta',
          busy: _busy,
          onTap: _submit,
        ),
        if (inv == null) ...[
          const SizedBox(height: 14),
          Center(
            child: TextButton(
              onPressed: () => context.canPop() ? context.pop() : context.go('/entrar'),
              child: const Text('Ya tengo cuenta', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
        ],
      ],
    );
  }
}

// ── Invitación ────────────────────────────────────────────────────────────

/// Pegar el enlace o el código, ver la invitación con la marca de quien invita y unirse.
class InvitationScreen extends ConsumerStatefulWidget {
  const InvitationScreen({super.key, this.initial});
  final String? initial;

  @override
  ConsumerState<InvitationScreen> createState() => _InvitationScreenState();
}

class _InvitationScreenState extends ConsumerState<InvitationScreen> {
  late final _code = TextEditingController(text: widget.initial);
  final _confetti = ConfettiController();
  PublicInvitation? _inv;
  bool _busy = false;
  bool _joined = false;
  String? _codeError;
  String? _error;
  int _shake = 0;

  @override
  void initState() {
    super.initState();
    if ((widget.initial ?? '').isNotEmpty) WidgetsBinding.instance.addPostFrameCallback((_) => _look());
  }

  InvitationBrand? _brand;

  @override
  void dispose() {
    _code.dispose();
    _confetti.dispose();
    // Al salir, la app vuelve a su marca (si nadie puso otra). Después del cuadro: no se puede
    // cambiar el estado mientras se desmonta el árbol.
    final brand = _inv?.brand;
    final notifier = _brand;
    if (brand != null && notifier != null) Future.microtask(() => notifier.clear(brand));
    super.dispose();
  }

  void _fail() {
    HapticFeedback.heavyImpact();
    setState(() => _shake++);
  }

  Future<void> _paste() async {
    // Primero solo se pregunta si hay texto: leerlo hace que Android avise "pegó del portapapeles".
    final has = await Clipboard.hasStrings();
    final text = has ? (await Clipboard.getData(Clipboard.kTextPlain))?.text?.trim() ?? '' : '';
    if (!mounted) return;
    if (text.isEmpty) {
      setState(() => _codeError = 'No hay nada copiado. Copia el enlace del mensaje o escribe el código.');
      return _fail();
    }
    HapticFeedback.selectionClick();
    _code.text = text;
    await _look();
  }

  Future<void> _look() async {
    final id = invitationIdFrom(_code.text);
    FocusManager.instance.primaryFocus?.unfocus();
    if (id == null) {
      setState(
        () => _codeError = _code.text.trim().isEmpty ? 'Pega el enlace o el código.' : 'Eso no parece un enlace de invitación.',
      );
      return _fail();
    }
    setState(() {
      _busy = true;
      _codeError = null;
      _error = null;
    });
    try {
      final inv = await ref.read(servicesProvider).account.invitation(id);
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      setState(() => _inv = inv);
      // Toda la app pasa a la marca de quien invita (y se queda así al unirse).
      final brand = ref.read(invitationBrandProvider.notifier);
      brand.show(inv.brand);
      _brand = brand;
    } catch (e) {
      if (!mounted) return;
      final err = ApiException.from(e);
      setState(() {
        _inv = null;
        _codeError = err.status == 404 ? 'No encontramos esa invitación. Revisa el enlace.' : null;
        _error = err.status == 404 ? null : err.message;
      });
      _fail();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _accept() async {
    final inv = _inv!;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(sessionProvider.notifier).acceptInvitation(inv.id);
      if (!mounted) return;
      HapticFeedback.heavyImpact();
      setState(() => _joined = true);
      _confetti.burst(origin: const Offset(0.5, 0.42), count: 110);
      await Future<void>.delayed(const Duration(milliseconds: 1700));
      if (mounted) context.go('/hoy');
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = ApiException.from(e).message);
      _fail();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionProvider);
    final signedIn = session.status == SessionStatus.ready;
    final myEmail = session.me?.user.email.toLowerCase();
    final inv = _inv;
    return Builder(
      builder: (context) => Confetti(
        controller: _confetti,
        colors: context.brand.ringColors,
        child: FormScaffold(
          title: 'Aceptar invitación',
          subtitle: 'Pega el enlace que te envió tu gym o tu entrenador, o escribe el código.',
          back: true,
          children: [
            Shake(
              trigger: _shake,
              child: AuthField(
                fieldKey: const Key('invitation-code'),
                controller: _code,
                label: 'Enlace o código',
                icon: Icons.link_rounded,
                textInputAction: TextInputAction.search,
                error: _codeError,
                onChanged: (_) => setState(() => _codeError = null),
                onSubmitted: (_) => _look(),
                trailing: _PasteButton(onTap: _busy ? null : _paste),
              ),
            ),
            const SizedBox(height: 14),
            AnimatedSwitcher(
              duration: const Duration(milliseconds: 260),
              child: inv == null
                  ? BrandButton(
                      key: const Key('invitation-search'),
                      label: 'Buscar invitación',
                      icon: Icons.search_rounded,
                      busy: _busy,
                      onTap: _look,
                    )
                  : const SizedBox(width: double.infinity),
            ),
            AnimatedSize(
              duration: const Duration(milliseconds: 260),
              curve: Curves.easeOutCubic,
              child: _error != null && inv == null ? FormError(text: _error!) : const SizedBox(width: double.infinity),
            ),
            AnimatedSwitcher(
              duration: const Duration(milliseconds: 420),
              switchInCurve: Motion.bouncyCurve,
              transitionBuilder: (c, a) => FadeTransition(
                opacity: a,
                child: ScaleTransition(scale: Tween(begin: 0.92, end: 1.0).animate(a), child: c),
              ),
              child: inv == null
                  ? const SizedBox(width: double.infinity)
                  : Padding(
                      key: ValueKey(inv.id),
                      padding: const EdgeInsets.only(top: 6),
                      child: _InvitationCard(
                        invitation: inv,
                        joined: _joined,
                        action: _actionFor(inv, signedIn: signedIn, myEmail: myEmail),
                        error: _error,
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _actionFor(PublicInvitation inv, {required bool signedIn, required String? myEmail}) {
    if (inv.status != 'pending') {
      return _StatusLine(
        icon: switch (inv.status) {
          'accepted' => Icons.check_circle_rounded,
          'expired' => Icons.schedule_rounded,
          _ => Icons.block_rounded,
        },
        text: switch (inv.status) {
          'accepted' => 'Esta invitación ya fue aceptada. Si fuiste tú, entra con tu cuenta.',
          'expired' => 'Esta invitación venció. Pide una nueva a ${inv.orgName}.',
          _ => 'Esta invitación fue anulada. Pide una nueva a ${inv.orgName}.',
        },
      );
    }
    if (inv.role != Role.client) {
      return const _StatusLine(
        icon: Icons.desktop_windows_rounded,
        text: 'Es una invitación para el equipo: acéptala desde el panel web en la computadora.',
      );
    }
    if (signedIn) {
      if (myEmail != null && myEmail != inv.email.toLowerCase()) {
        return _StatusLine(
          icon: Icons.alternate_email_rounded,
          text: 'Es para ${inv.email} y entraste con $myEmail. Sal y entra con ese correo.',
        );
      }
      return BrandButton(
        key: const Key('invitation-accept'),
        label: 'Unirme a ${inv.orgName}',
        icon: Icons.group_add_rounded,
        busy: _busy,
        onTap: _joined ? null : _accept,
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        BrandButton(
          key: const Key('invitation-signup'),
          label: 'Crear cuenta y unirme',
          icon: Icons.person_add_alt_1_rounded,
          onTap: () => context.push('/crear-cuenta', extra: inv),
        ),
        const SizedBox(height: 10),
        BrandButton(
          key: const Key('invitation-login'),
          label: 'Ya tengo cuenta',
          secondary: true,
          onTap: () => context.push('/entrar-invitacion', extra: inv),
        ),
      ],
    );
  }
}

class _PasteButton extends StatelessWidget {
  const _PasteButton({this.onTap});
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      button: true,
      label: 'Pegar enlace copiado',
      excludeSemantics: true,
      child: Pressable(
        onTap: onTap,
        child: Container(
          key: const Key('invitation-paste'),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(12)),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.content_paste_rounded, size: 16, color: b.softForeground),
              const SizedBox(width: 5),
              Text(
                'Pegar',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: b.softForeground),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _StatusLine extends StatelessWidget {
  const _StatusLine({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final g = context.brand.grays;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: g.secondary.withValues(alpha: 0.7), borderRadius: BorderRadius.circular(16)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 20, color: g.mutedForeground),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: TextStyle(fontSize: 14, height: 1.35, fontWeight: FontWeight.w600, color: g.foreground),
            ),
          ),
        ],
      ),
    );
  }
}

String _expiry(DateTime? at, {DateTime? now}) {
  if (at == null) return '';
  final n = (now ?? DateTime.now()).toLocal();
  final l = at.toLocal(); // llega en la zona del gym; se cuenta en días del teléfono
  final days = DateTime(l.year, l.month, l.day).difference(DateTime(n.year, n.month, n.day)).inDays;
  if (days <= 0) return 'Vence hoy';
  if (days == 1) return 'Vence mañana';
  return 'Vence en $days días';
}

/// La invitación como tarjeta de la organización: su degradado, su avatar y qué te ofrece.
class _InvitationCard extends StatelessWidget {
  const _InvitationCard({required this.invitation, required this.action, required this.joined, this.error});
  final PublicInvitation invitation;
  final Widget action;
  final bool joined;
  final String? error;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final inv = invitation;
    final kind = inv.orgKind == 'trainer' ? 'Entrenador' : 'Gym';
    final pending = inv.status == 'pending';
    return Container(
      key: const Key('invitation-card'),
      decoration: BoxDecoration(
        color: g.card,
        borderRadius: BorderRadius.circular(30),
        boxShadow: [BoxShadow(color: b.glow.withValues(alpha: 0.45), blurRadius: 30, offset: const Offset(0, 14))],
        border: Border.all(color: b.dark ? Colors.white.withValues(alpha: 0.06) : g.border.withValues(alpha: 0.6)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Cabecera con la marca: el avatar asoma sobre el borde.
          Container(
            height: 104,
            decoration: BoxDecoration(gradient: b.heroGradient),
            child: Stack(
              children: [
                // ClipRect: un CustomPaint puede pintar fuera de su tamaño y el Stack no lo recorta.
                Positioned.fill(
                  child: ClipRect(
                    child: CustomPaint(painter: _RingsPainter(color: b.fillForeground.withValues(alpha: 0.13))),
                  ),
                ),
                Positioned(
                  right: 16,
                  top: 14,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: b.fillForeground.withValues(alpha: 0.18),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      kind,
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: b.fillForeground),
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // El avatar asoma sobre el borde de la cabecera.
                SizedBox(
                  height: 40,
                  child: OverflowBox(
                    alignment: Alignment.bottomLeft,
                    maxHeight: 76,
                    child: Container(
                      padding: const EdgeInsets.all(4),
                      decoration: BoxDecoration(color: g.card, shape: BoxShape.circle),
                      child: AnimatedSwitcher(
                        duration: const Duration(milliseconds: 380),
                        switchInCurve: Motion.bouncyCurve,
                        transitionBuilder: (c, a) => ScaleTransition(scale: a, child: c),
                        child: joined
                            ? Container(
                                key: const ValueKey('joined'),
                                width: 68,
                                height: 68,
                                decoration: BoxDecoration(gradient: b.heroGradient, shape: BoxShape.circle),
                                child: Icon(Icons.check_rounded, size: 38, color: b.fillForeground),
                              )
                            : OrgAvatar(key: const ValueKey('avatar'), org: inv.org, size: 68),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Builder(
                  builder: (_) => Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      AnimatedSwitcher(
                        duration: const Duration(milliseconds: 300),
                        child: Text(
                          joined ? '¡Ya eres parte de ${inv.orgName}!' : inv.orgName,
                          key: ValueKey(joined),
                          style: const TextStyle(fontSize: 25, fontWeight: FontWeight.w800, letterSpacing: -0.6, height: 1.15),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        joined
                            ? 'Abriendo tu plan…'
                            : pending
                            ? 'Te invita a entrenar con su equipo: tu rutina, tu dieta y mensajes con tu entrenador.'
                            : 'Invitación para ${inv.email}',
                        style: TextStyle(fontSize: 14.5, height: 1.4, fontWeight: FontWeight.w600, color: g.mutedForeground),
                      ),
                      if (pending && !joined) ...[
                        const SizedBox(height: 14),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            _Fact(icon: Icons.alternate_email_rounded, text: inv.email),
                            if (inv.expiresAt != null) _Fact(icon: Icons.schedule_rounded, text: _expiry(inv.expiresAt)),
                          ],
                        ),
                      ],
                      const SizedBox(height: 18),
                      if (!joined) action,
                      AnimatedSize(
                        duration: const Duration(milliseconds: 260),
                        curve: Curves.easeOutCubic,
                        child: error != null ? FormError(text: error!) : const SizedBox(width: double.infinity),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: b.soft.withValues(alpha: b.dark ? 0.5 : 0.8),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: b.softForeground),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              text,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: b.softForeground),
            ),
          ),
        ],
      ),
    );
  }
}

/// Anillos concéntricos que salen de la esquina: textura de la cabecera de la tarjeta.
class _RingsPainter extends CustomPainter {
  _RingsPainter({required this.color});
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.4;
    final c = Offset(size.width * 0.86, size.height * 1.1);
    for (var r = 30.0; r < size.width; r += 26) {
      canvas.drawCircle(c, r, p);
    }
  }

  @override
  bool shouldRepaint(_RingsPainter old) => old.color != color;
}
