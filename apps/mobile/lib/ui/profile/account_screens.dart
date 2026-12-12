import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/theme/app_theme.dart';
import '../../models/account.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../auth/auth_screens.dart' show AuthField, FormError, FormScaffold, PasswordStrength, Shake, authMessage;
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../fx/skeleton.dart';

bool _wrongPassword(Object e) {
  final err = ApiException.from(e);
  return err.reason == 'INVALID_PASSWORD' || err.reason == 'CREDENTIAL_ACCOUNT_NOT_FOUND';
}

// ── Cambiar contraseña ────────────────────────────────────────────────────

class PasswordScreen extends ConsumerStatefulWidget {
  const PasswordScreen({super.key});

  @override
  ConsumerState<PasswordScreen> createState() => _PasswordScreenState();
}

class _PasswordScreenState extends ConsumerState<PasswordScreen> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  String? _currentError;
  String? _nextError;
  String? _error;
  bool _others = true;
  bool _busy = false;
  int _shake = 0;

  @override
  void initState() {
    super.initState();
    _current.addListener(() => setState(() => _currentError = null));
    _next.addListener(() => setState(() => _nextError = null));
  }

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final current = _current.text;
    final next = _next.text;
    setState(() {
      _error = null;
      _currentError = current.isEmpty ? 'Escribe tu contraseña actual.' : null;
      _nextError = next.length < 8
          ? 'Usa al menos 8 caracteres.'
          : next == current
          ? 'La nueva debe ser distinta de la actual.'
          : null;
    });
    if (_currentError != null || _nextError != null) {
      setState(() => _shake++);
      HapticFeedback.heavyImpact();
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _busy = true);
    try {
      await ref.read(sessionProvider.notifier).changePassword(current, next, signOutOthers: _others);
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      showToast(context, _others ? 'Contraseña cambiada. Cerramos tus otras sesiones.' : 'Contraseña cambiada');
      context.pop();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        if (_wrongPassword(e)) {
          _currentError = 'No es tu contraseña actual.';
        } else {
          _error = authMessage(e);
        }
        _shake++;
      });
      HapticFeedback.heavyImpact();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return FormScaffold(
      back: true,
      title: 'Cambiar contraseña',
      subtitle: 'Primero la actual, para confirmar que eres tú. La nueva necesita al menos 8 caracteres.',
      children: [
        Shake(
          trigger: _shake,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AuthField(
                controller: _current,
                fieldKey: const Key('password-current'),
                label: 'Contraseña actual',
                icon: Icons.lock_outline_rounded,
                password: true,
                error: _currentError,
                autofillHints: const [AutofillHints.password],
              ),
              const SizedBox(height: 12),
              AuthField(
                controller: _next,
                fieldKey: const Key('password-new'),
                label: 'Contraseña nueva',
                icon: Icons.key_rounded,
                password: true,
                error: _nextError,
                autofillHints: const [AutofillHints.newPassword],
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _submit(),
                below: PasswordStrength(password: _next.text),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Surface(
          padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
          child: MergeSemantics(
            child: Row(
              children: [
                Icon(Icons.devices_other_rounded, color: b.softForeground),
                const SizedBox(width: 12),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Cerrar las demás sesiones', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                      SizedBox(height: 2),
                      Muted('Este teléfono sigue abierto; los demás tendrán que entrar con la nueva.', size: 12.5),
                    ],
                  ),
                ),
                Switch(
                  key: const Key('password-others'),
                  value: _others,
                  activeThumbColor: b.fillForeground,
                  activeTrackColor: b.fill,
                  onChanged: (v) => setState(() => _others = v),
                ),
              ],
            ),
          ),
        ),
        AnimatedSize(
          duration: const Duration(milliseconds: 260),
          child: _error == null ? const SizedBox(width: double.infinity) : FormError(text: _error!),
        ),
        const SizedBox(height: 22),
        BrandButton(
          key: const Key('password-submit'),
          label: 'Cambiar contraseña',
          icon: Icons.check_rounded,
          busy: _busy,
          onTap: _submit,
        ),
      ],
    );
  }
}

// ── Sesiones abiertas ─────────────────────────────────────────────────────

class OpenSessions {
  const OpenSessions(this.current, this.others);
  final AccountSession? current;
  final List<AccountSession> others;
}

final openSessionsProvider = FutureProvider.autoDispose<OpenSessions>((ref) async {
  final auth = ref.watch(servicesProvider).auth;
  final (list, currentId) = await (auth.sessions(), auth.currentSessionId()).wait;
  list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
  final current = list.where((s) => s.id == currentId).firstOrNull;
  return OpenSessions(current, list.where((s) => s.id != currentId).toList());
});

class SessionsScreen extends ConsumerStatefulWidget {
  const SessionsScreen({super.key});

  @override
  ConsumerState<SessionsScreen> createState() => _SessionsScreenState();
}

class _SessionsScreenState extends ConsumerState<SessionsScreen> {
  /// Cerradas aquí: salen de la lista con animación sin esperar a recargar.
  final _closed = <String>{};
  final _closing = <String>{};
  bool _closingAll = false;

  Future<void> _close(AccountSession s) async {
    setState(() => _closing.add(s.id));
    try {
      await ref.read(servicesProvider).auth.revokeSession(s.token);
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      setState(() => _closed.add(s.id));
      showToast(context, 'Cerraste la sesión en ${s.device.name}');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _closing.remove(s.id));
    }
  }

  Future<void> _closeAll(List<AccountSession> others) async {
    final ok = await showConfirmSheet(
      context,
      title: '¿Cerrar las demás?',
      message: others.length == 1
          ? 'Se cerrará en ${others.first.device.name}. Este teléfono sigue abierto.'
          : 'Se cerrará en ${others.length} dispositivos. Este teléfono sigue abierto.',
      confirm: 'Cerrar',
      cancel: 'Cancelar',
      icon: Icons.devices_rounded,
    );
    if (!ok || !mounted) return;
    setState(() => _closingAll = true);
    try {
      await ref.read(servicesProvider).auth.revokeOtherSessions();
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      setState(() => _closed.addAll(others.map((s) => s.id)));
      showToast(context, 'Listo: solo queda abierta en este teléfono');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _closingAll = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = ref.watch(openSessionsProvider);
    return FormScaffold(
      back: true,
      title: 'Sesiones abiertas',
      subtitle: 'Dónde está abierta tu cuenta. Si no reconoces alguna, ciérrala y cambia tu contraseña.',
      children: [
        AsyncBody<OpenSessions>(
          value: data,
          onRetry: () => ref.invalidate(openSessionsProvider),
          loading: const _SessionsSkeleton(),
          builder: (s) {
            final others = s.others.where((o) => !_closed.contains(o.id)).toList();
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (s.current != null) ...[_SessionCard(session: s.current!, current: true), const SizedBox(height: 22)],
                Padding(
                  padding: const EdgeInsets.fromLTRB(6, 0, 6, 10),
                  child: Text(
                    'OTROS DISPOSITIVOS',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.4,
                      color: context.grays.mutedForeground,
                    ),
                  ),
                ),
                AnimatedSize(
                  duration: const Duration(milliseconds: 320),
                  curve: Curves.easeOutCubic,
                  alignment: Alignment.topCenter,
                  child: others.isEmpty
                      ? const _OnlyHere(key: Key('sessions-only-here'))
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            for (final o in s.others)
                              _Leaving(
                                key: ValueKey(o.id),
                                gone: _closed.contains(o.id),
                                child: Padding(
                                  padding: const EdgeInsets.only(bottom: 10),
                                  child: _SessionCard(
                                    session: o,
                                    busy: _closing.contains(o.id) || _closingAll,
                                    onClose: () => _close(o),
                                  ),
                                ),
                              ),
                            const SizedBox(height: 8),
                            BrandButton(
                              key: const Key('sessions-close-others'),
                              label: others.length == 1 ? 'Cerrar la otra sesión' : 'Cerrar las ${others.length} demás',
                              icon: Icons.logout_rounded,
                              secondary: true,
                              busy: _closingAll,
                              onTap: () => _closeAll(others),
                            ),
                          ],
                        ),
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// Se pliega y se desvanece cuando [gone] pasa a true.
class _Leaving extends StatelessWidget {
  const _Leaving({super.key, required this.gone, required this.child});
  final bool gone;
  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedSize(
    duration: const Duration(milliseconds: 340),
    curve: Curves.easeInOutCubic,
    alignment: Alignment.topCenter,
    child: AnimatedOpacity(
      opacity: gone ? 0 : 1,
      duration: const Duration(milliseconds: 200),
      child: gone ? const SizedBox(width: double.infinity) : child,
    ),
  );
}

class _SessionCard extends StatelessWidget {
  const _SessionCard({required this.session, this.current = false, this.busy = false, this.onClose});
  final AccountSession session;
  final bool current;
  final bool busy;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final d = session.device;
    final icon = switch (d.kind) {
      DeviceKind.phone => Icons.smartphone_rounded,
      DeviceKind.computer => Icons.laptop_mac_rounded,
      DeviceKind.unknown => Icons.devices_other_rounded,
    };
    final when = current ? 'Abierta ${agoText(session.createdAt)}' : 'Activa ${agoText(session.updatedAt)}';
    return Surface(
      key: Key(current ? 'session-current' : 'session-${session.id}'),
      padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
      child: Row(
        children: [
          Container(
            width: 48,
            height: 48,
            decoration: BoxDecoration(
              gradient: current ? b.heroGradient : null,
              color: current ? null : b.soft,
              borderRadius: BorderRadius.circular(16),
              boxShadow: current ? b.lift : null,
            ),
            child: Icon(icon, color: current ? b.fillForeground : b.softForeground),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Flexible(
                      child: Text(
                        d.name,
                        // Dos líneas antes de cortar: "Emulador de Android" o "Samsung Galaxy S24 Ultra".
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                      ),
                    ),
                    if (current) ...[
                      const SizedBox(width: 8),
                      Container(
                        margin: const EdgeInsets.only(top: 2),
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(20)),
                        child: Text(
                          'Este teléfono',
                          style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: b.softForeground),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  '${d.detail} · $when',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: g.mutedForeground),
                ),
              ],
            ),
          ),
          if (onClose != null)
            busy
                ? const Padding(
                    padding: EdgeInsets.all(12),
                    child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)),
                  )
                : TextButton(
                    key: Key('session-close-${session.id}'),
                    onPressed: onClose,
                    style: TextButton.styleFrom(foregroundColor: b.dark ? const Color(0xffff7a7a) : context.brand.danger),
                    child: Text(
                      'Cerrar',
                      semanticsLabel: 'Cerrar sesión en ${d.name}',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
        ],
      ),
    );
  }
}

class _OnlyHere extends StatelessWidget {
  const _OnlyHere({super.key});

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Surface(
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          Icon(Icons.verified_user_rounded, color: b.fill, size: 26),
          const SizedBox(width: 12),
          const Expanded(
            child: Text(
              'Tu cuenta solo está abierta en este teléfono.',
              style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}

class _SessionsSkeleton extends StatelessWidget {
  const _SessionsSkeleton();

  @override
  Widget build(BuildContext context) => const Shimmer(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Bone(height: 78, radius: 28),
        SizedBox(height: 44),
        Bone(height: 78, radius: 28),
        SizedBox(height: 10),
        Bone(height: 78, radius: 28),
      ],
    ),
  );
}

// ── Eliminar cuenta ───────────────────────────────────────────────────────

class DeleteAccountScreen extends ConsumerStatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  ConsumerState<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends ConsumerState<DeleteAccountScreen> {
  final _password = TextEditingController();
  String? _passwordError;
  String? _error;
  bool _busy = false;
  int _shake = 0;

  @override
  void initState() {
    super.initState();
    _password.addListener(() => setState(() => _passwordError = null));
  }

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _error = null;
      _passwordError = _password.text.isEmpty ? 'Escribe tu contraseña para confirmar.' : null;
    });
    if (_passwordError != null) {
      setState(() => _shake++);
      HapticFeedback.heavyImpact();
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    final ok = await showConfirmSheet(
      context,
      title: '¿Eliminar tu cuenta?',
      message: 'No se puede deshacer. Tus datos personales se borran ahora mismo.',
      confirm: 'Eliminar',
      cancel: 'Cancelar',
      icon: Icons.delete_forever_rounded,
      danger: true,
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    // La entrada, adonde se llega al salir la sesión, se despide en vez de dar la bienvenida.
    final farewell = ref.read(farewellProvider.notifier)..set(true);
    try {
      await ref.read(sessionProvider.notifier).deleteAccount(_password.text);
    } catch (e) {
      farewell.set(false);
      if (!mounted) return;
      final err = ApiException.from(e);
      setState(() {
        if (_wrongPassword(e)) {
          _passwordError = 'No es tu contraseña.';
        } else if (err.reason == 'OWNS_ORGANIZATIONS') {
          final orgs = (err.details?['orgs'] as List? ?? const [])
              .map((o) => o is Map ? '${o['name']}' : '')
              .where((n) => n.isNotEmpty)
              .toList();
          _error = orgs.isEmpty
              ? err.message
              : 'Eres dueño de ${orgs.join(', ')}. Antes pásala a otra persona del equipo o elimínala desde el panel web.';
        } else {
          _error = authMessage(e);
        }
        _shake++;
      });
      HapticFeedback.heavyImpact();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final red = b.dark ? const Color(0xffff7a7a) : context.brand.danger;
    final me = ref.watch(meProvider);
    return FormScaffold(
      back: true,
      title: 'Eliminar cuenta',
      subtitle: 'Esto no se puede deshacer. Antes de seguir, mira qué pasa con tus datos.',
      children: [
        _Fate(
          icon: Icons.delete_outline_rounded,
          color: red,
          title: 'Se borra',
          lines: const [
            'Tu nombre, correo, celular y foto.',
            'Tus fotos del cuerpo, de comidas y las que mandaste en mensajes.',
            'Tu acceso en todos los teléfonos y navegadores.',
          ],
        ),
        const SizedBox(height: 12),
        _Fate(
          icon: Icons.inventory_2_outlined,
          color: b.softForeground,
          title: 'Queda con tu equipo, sin tu nombre',
          lines: const [
            'Entrenamientos, comidas, medidas y mensajes de texto, a nombre de "Cuenta eliminada".',
            'Tu correo queda libre: podrás crear otra cuenta con él.',
          ],
        ),
        const SizedBox(height: 22),
        Shake(
          trigger: _shake,
          child: AuthField(
            controller: _password,
            fieldKey: const Key('delete-password'),
            label: 'Tu contraseña',
            icon: Icons.lock_outline_rounded,
            password: true,
            error: _passwordError,
            helper: me == null ? null : 'Escribe la contraseña de ${me.email}.',
            autofillHints: const [AutofillHints.password],
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _submit(),
          ),
        ),
        AnimatedSize(
          duration: const Duration(milliseconds: 260),
          child: _error == null ? const SizedBox(width: double.infinity) : FormError(text: _error!),
        ),
        const SizedBox(height: 22),
        Semantics(
          button: true,
          container: true,
          label: 'Eliminar mi cuenta',
          onTap: _busy ? null : _submit, // excludeSemantics se lleva el del Pressable
          excludeSemantics: true,
          child: Pressable(
            key: const Key('delete-submit'),
            onTap: _busy ? null : _submit,
            child: Container(
              height: 56,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: red.withValues(alpha: b.dark ? 0.18 : 0.1),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: red.withValues(alpha: 0.4)),
              ),
              child: _busy
                  ? PulseDots(color: red)
                  : Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.delete_forever_rounded, color: red),
                        const SizedBox(width: 8),
                        Flexible(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              'Eliminar mi cuenta',
                              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: red),
                            ),
                          ),
                        ),
                      ],
                    ),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Center(
          child: TextButton(
            onPressed: () => context.pop(),
            child: const Text('Mejor no', style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ),
      ],
    );
  }
}

class _Fate extends StatelessWidget {
  const _Fate({required this.icon, required this.color, required this.title, required this.lines});
  final IconData icon;
  final Color color;
  final String title;
  final List<String> lines;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Surface(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: color.withValues(alpha: b.dark ? 0.16 : 0.1),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(icon, color: color, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
            ],
          ),
          const SizedBox(height: 10),
          for (final l in lines)
            Padding(
              padding: const EdgeInsets.only(top: 6, left: 4),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 7),
                    child: Container(
                      width: 5,
                      height: 5,
                      decoration: BoxDecoration(shape: BoxShape.circle, color: color),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(child: Muted(l, size: 14)),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
