import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../common.dart';

export 'entry.dart';

/// Un correo con forma de correo (el servidor revisa el resto).
final emailRe = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$');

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

/// Pantallas de formulario de la cuenta (contraseña, eliminar, avisos): fondo de la marca, título
/// grande y el contenido. Tocar fuera cierra el teclado.
class FormScaffold extends StatelessWidget {
  const FormScaffold({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
    this.back = false,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;
  final bool back;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final top = <Widget>[
      Text(title, style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w800, letterSpacing: -1.2, height: 1.12)),
      const SizedBox(height: 8),
      Text(
        subtitle,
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
                        // Sin cascada: aparecen con la transición, que cruza las dos pantallas.
                        children: all,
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
    this.autofocus = false,
    this.focusNode,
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

  /// Toma el foco al aparecer (lo único que falta escribir en ese paso).
  final bool autofocus;

  /// Para devolverle el foco desde fuera (p. ej. tras una contraseña incorrecta).
  final FocusNode? focusNode;

  @override
  State<AuthField> createState() => _AuthFieldState();
}

class _AuthFieldState extends State<AuthField> {
  FocusNode? _own;
  FocusNode get _focus => widget.focusNode ?? (_own ??= FocusNode());
  late bool _hidden = widget.password;

  void _refresh() => setState(() {});

  @override
  void initState() {
    super.initState();
    _focus.addListener(_refresh);
  }

  @override
  void didUpdateWidget(AuthField old) {
    super.didUpdateWidget(old);
    if (old.focusNode != widget.focusNode) {
      (old.focusNode ?? _own)?.removeListener(_refresh);
      _focus.addListener(_refresh);
    }
  }

  @override
  void dispose() {
    _focus.removeListener(_refresh);
    _own?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final focused = _focus.hasFocus;
    final error = widget.error;
    final danger = b.dark ? const Color(0xffff7a7a) : context.brand.danger;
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
              color: error != null
                  ? danger
                  : (focused ? b.fill : (b.dark ? Colors.white.withValues(alpha: 0.08) : g.input)),
              width: focused || error != null ? 2 : 1,
            ),
            boxShadow: focused
                ? b.lift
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
                  autofocus: widget.autofocus,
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
                    // Alto: ~60 px, cómodos para el pulgar; la etiqueta sube al escribir.
                    contentPadding: const EdgeInsets.fromLTRB(8, 13, 8, 13),
                    floatingLabelStyle: TextStyle(color: accent, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              if (widget.readOnly)
                // Ya viene dado (el correo de la invitación): confirmado, no bloqueado.
                Padding(
                  padding: const EdgeInsets.only(right: 16),
                  child: Icon(Icons.verified_rounded, size: 20, color: b.fill),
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
    final danger = b.dark ? const Color(0xffff7a7a) : context.brand.danger;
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

// ── Contraseña nueva ──────────────────────────────────────────────────────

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
      b.dark ? const Color(0xffff7a7a) : context.brand.danger,
      const Color(0xfff59e0b),
      b.fill,
      const Color(0xff10b981),
    ];
    // El requisito, completo y en su línea: se vuelve verde con su check al cumplirse.
    final met = password.length >= 8;
    final missing = 8 - password.length;
    final need = password.isEmpty || met ? 'Al menos 8 caracteres' : 'Al menos 8 caracteres (faltan $missing)';
    final strength = switch (score) {
      0 || 1 => 'Aceptable',
      2 => 'Buena',
      _ => 'Fuerte',
    };
    final c = password.isEmpty ? g.mutedForeground : colors[score];
    final needColor = met ? b.success : (password.isEmpty ? g.mutedForeground : b.warning);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 10, 4, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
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
            ],
          ),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 220),
                transitionBuilder: (child, a) => ScaleTransition(scale: a, child: child),
                child: Icon(
                  met ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                  key: ValueKey(met),
                  size: 17,
                  color: needColor,
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  need,
                  style: TextStyle(fontSize: 13, height: 1.3, fontWeight: FontWeight.w700, color: needColor),
                ),
              ),
              if (met) ...[
                const SizedBox(width: 10),
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 200),
                  child: Text(
                    strength,
                    key: ValueKey(strength),
                    style: TextStyle(fontSize: 13, height: 1.3, fontWeight: FontWeight.w800, color: c),
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}
