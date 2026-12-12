import 'package:clock/clock.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/device.dart';
import '../../core/theme/app_theme.dart';
import '../../models/org.dart';
import '../../state/mode.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../auth/auth_screens.dart' show AuthField, authMessage;
import '../brand/rc_logo.dart';
import '../direct/subscription_screen.dart' show mySubscriptionProvider, subscriptionSummary;
import '../common.dart';
import '../food/photo_screen.dart' show pickImageProvider;
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../pro/my_plan_screen.dart' show canSeePlan;

/// Lo que acepta la API para el celular: números, espacios, paréntesis, guiones y un + al inicio.
final _phoneRe = RegExp(r'^\+?[0-9 ()-]*$');

String? phoneError(String phone) {
  final p = phone.trim();
  if (p.isEmpty) return null;
  if (!_phoneRe.hasMatch(p)) return 'Solo números, espacios y un + al inicio.';
  final digits = p.replaceAll(RegExp('[^0-9]'), '').length;
  if (digits < 6 || digits > 15) return 'Revisa el número: le faltan o le sobran dígitos.';
  return null;
}

final _versionProvider = FutureProvider<String?>((ref) => appVersion());

/// Mi cuenta: foto, datos, correo, seguridad y salida.
class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  late final _name = TextEditingController(text: ref.read(meProvider)?.name ?? '');
  late final _phone = TextEditingController(text: ref.read(meProvider)?.phone ?? '');
  String? _nameError;
  String? _phoneError;
  bool _saving = false;
  bool _photoBusy = false;
  bool _verifyBusy = false;
  bool _verifySent = false;

  @override
  void initState() {
    super.initState();
    _name.addListener(_changed);
    _phone.addListener(_changed);
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    super.dispose();
  }

  void _changed() => setState(() {
    _nameError = null;
    _phoneError = null;
  });

  bool _dirty(Person? me) => me != null && (_name.text.trim() != me.name || _phone.text.trim() != (me.phone ?? ''));

  Future<void> _save() async {
    final name = _name.text.trim();
    final phone = _phone.text.trim();
    setState(() {
      _nameError = name.isEmpty ? 'Escribe tu nombre.' : null;
      _phoneError = phoneError(phone);
    });
    if (_nameError != null || _phoneError != null) {
      HapticFeedback.heavyImpact();
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _saving = true);
    try {
      await ref.read(sessionProvider.notifier).updateProfile(name: name, phone: phone);
      if (!mounted) return;
      _name.text = ref.read(meProvider)?.name ?? name;
      _phone.text = ref.read(meProvider)?.phone ?? '';
      showToast(context, 'Datos guardados');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _photo(Person me) async {
    final hasPhoto = me.image != null;
    final action = await showGlassSheet<String>(context, builder: (context) => _PhotoSheet(hasPhoto: hasPhoto));
    if (action == null || !mounted) return;
    final notifier = ref.read(sessionProvider.notifier);
    if (action == 'remove') {
      setState(() => _photoBusy = true);
      try {
        await notifier.removePhoto();
        if (mounted) showToast(context, 'Quitaste tu foto');
      } catch (e) {
        if (mounted) showToast(context, ApiException.from(e).message, error: true);
      } finally {
        if (mounted) setState(() => _photoBusy = false);
      }
      return;
    }
    final image = await ref.read(pickImageProvider)(action == 'camera' ? ImageSource.camera : ImageSource.gallery);
    if (image == null || !mounted) return;
    setState(() => _photoBusy = true);
    try {
      await notifier.setPhoto(image);
      if (!mounted) return;
      HapticFeedback.mediumImpact();
      showToast(context, hasPhoto ? 'Foto cambiada' : 'Foto guardada');
    } catch (e) {
      if (mounted) showToast(context, ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _photoBusy = false);
    }
  }

  Future<void> _resendVerification(String email) async {
    setState(() => _verifyBusy = true);
    try {
      await ref.read(servicesProvider).auth.sendVerification(email);
      if (mounted) setState(() => _verifySent = true);
    } catch (e) {
      if (mounted) showToast(context, authMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _verifyBusy = false);
    }
  }

  Future<void> _signOut() async {
    final ok = await showConfirmSheet(
      context,
      title: '¿Cerrar sesión?',
      message: 'Para volver a entrar en este teléfono necesitarás tu correo y tu contraseña.',
      confirm: 'Cerrar sesión',
      cancel: 'Quedarme',
      icon: Icons.logout_rounded,
    );
    if (ok) await ref.read(sessionProvider.notifier).signOut();
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider);
    final b = context.brand;
    final g = b.grays;
    final dirty = _dirty(me);
    final version = ref.watch(_versionProvider).value;
    final children = <Widget>[
      if (me != null) ...[
        _Header(me: me, busy: _photoBusy, onPhoto: () => _photo(me)),
        if (me.emailVerified == false) ...[
          const SizedBox(height: 22),
          _VerifyCard(
            email: me.email,
            busy: _verifyBusy,
            sent: _verifySent,
            onResend: () => _resendVerification(me.email),
          ),
        ],
      ],
      const SectionLabel('Tus datos'),
      Surface(
        padding: const EdgeInsets.fromLTRB(14, 16, 14, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AuthField(
              controller: _name,
              fieldKey: const Key('profile-name'),
              label: 'Nombre y apellido',
              icon: Icons.person_outline_rounded,
              error: _nameError,
              textCapitalization: TextCapitalization.words,
              autofillHints: const [AutofillHints.name],
            ),
            const SizedBox(height: 12),
            AuthField(
              controller: _phone,
              fieldKey: const Key('profile-phone'),
              label: 'Celular',
              icon: Icons.phone_iphone_rounded,
              error: _phoneError,
              // Por su cuenta no hay quien le escriba: solo sirve para su cuenta.
              helper: ref.watch(modeProvider) == AppMode.direct
                  ? 'Para tu cuenta; no lo mostramos a nadie.'
                  : 'Tu entrenador lo usa para escribirte por WhatsApp.',
              keyboardType: TextInputType.phone,
              autofillHints: const [AutofillHints.telephoneNumber],
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => dirty ? _save() : null,
            ),
            AnimatedSize(
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: dirty
                  ? Padding(
                      padding: const EdgeInsets.only(top: 16),
                      child: BrandButton(
                        key: const Key('profile-save'),
                        label: 'Guardar cambios',
                        icon: Icons.check_rounded,
                        busy: _saving,
                        onTap: _save,
                      ),
                    )
                  : const SizedBox(width: double.infinity),
            ),
          ],
        ),
      ),
      if (ref.watch(modeProvider) != AppMode.professional) ...[
        const SectionLabel('Tu plan'),
        SettingsGroup(
          children: [
            SettingsRow(
              key: const Key('go-ficha'),
              icon: Icons.assignment_ind_outlined,
              title: 'Mi ficha',
              subtitle: 'Objetivo, lesiones, horarios y comidas',
              onTap: () => context.push('/perfil/ficha'),
            ),
          ],
        ),
      ],
      if (ref.watch(modeProvider) == AppMode.direct) ...[
        const SectionLabel('Tu entrenador IA'),
        SettingsGroup(
          children: [
            SettingsRow(
              key: const Key('go-subscription'),
              icon: Icons.auto_awesome_outlined,
              title: 'Mi suscripción',
              subtitle: ref.watch(mySubscriptionProvider).whenOrNull(data: (s) => subscriptionSummary(s, clock.now())) ??
                  'Prueba, activa o en pausa',
              onTap: () => context.push('/suscripcion'),
            ),
            SettingsRow(
              key: const Key('go-catalog'),
              icon: Icons.search_rounded,
              title: 'Buscar un profesional',
              subtitle: 'Un entrenador o nutricionista de verdad',
              onTap: () => context.go('/profesionales'),
            ),
          ],
        ),
      ],
      if (ref.watch(modeProvider) == AppMode.professional) ...[
        const SectionLabel('Tu trabajo'),
        SettingsGroup(
          children: [
            SettingsRow(
              key: const Key('go-requests'),
              icon: Icons.person_add_alt_rounded,
              title: 'Solicitudes del catálogo',
              subtitle: 'Gente que quiere entrenar contigo',
              onTap: () => context.push('/pro/solicitudes'),
            ),
            SettingsRow(
              key: const Key('go-public-profile'),
              icon: Icons.storefront_outlined,
              title: 'Tu perfil público',
              subtitle: 'Aparecer en el catálogo, sin precios',
              onTap: () => context.push('/pro/perfil-publico'),
            ),
            if (canSeePlan(ref))
              SettingsRow(
                key: const Key('go-my-plan'),
                icon: Icons.groups_2_outlined,
                title: 'Mi plan',
                subtitle: 'Usuarios activos y los que se cobran este mes',
                onTap: () => context.push('/pro/plan'),
              ),
          ],
        ),
      ],
      const SectionLabel('Seguridad'),
      SettingsGroup(
        children: [
          SettingsRow(
            key: const Key('go-password'),
            icon: Icons.lock_outline_rounded,
            title: 'Cambiar contraseña',
            subtitle: 'Te pedimos la actual por seguridad',
            onTap: () => context.push('/perfil/contrasena'),
          ),
          SettingsRow(
            key: const Key('go-sessions'),
            icon: Icons.devices_rounded,
            title: 'Sesiones abiertas',
            subtitle: 'Teléfonos y navegadores con tu cuenta',
            onTap: () => context.push('/perfil/sesiones'),
          ),
        ],
      ),
      const SectionLabel('Cuenta'),
      SettingsGroup(
        children: [
          SettingsRow(
            key: const Key('sign-out'),
            icon: Icons.logout_rounded,
            title: 'Cerrar sesión',
            subtitle: 'Salir en este teléfono',
            onTap: _signOut,
            chevron: false,
          ),
          SettingsRow(
            key: const Key('go-delete'),
            icon: Icons.delete_outline_rounded,
            title: 'Eliminar cuenta',
            subtitle: 'Borra tus datos personales para siempre',
            danger: true,
            onTap: () => context.push('/perfil/eliminar'),
          ),
        ],
      ),
      const SizedBox(height: 26),
      // El pie de la plataforma (docs/MARCA.md): el logo de Rutina Club y la versión, también
      // dentro de un gym.
      if (version != null)
        Semantics(
          key: const Key('app-version'),
          label: 'Rutina Club $version',
          excludeSemantics: true,
          child: Column(
            children: [
              RcLogo(capHeight: 12, ink: RcInk.of(context)),
              const SizedBox(height: 8),
              Muted('Versión $version', size: 12.5),
            ],
          ),
        ),
    ];
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: b.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: g.canvas,
        body: BrandBackdrop(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            excludeFromSemantics: true,
            onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
            child: SafeArea(
              bottom: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 8, 14, 0),
                    child: Row(
                      children: [
                        RoundIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Volver', onTap: () => context.pop()),
                        const SizedBox(width: 12),
                        const Text('Mi cuenta', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                      ],
                    ),
                  ),
                  Expanded(
                    child: ListView(
                      key: const Key('profile-list'),
                      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                      padding: EdgeInsets.fromLTRB(20, 18, 20, 40 + MediaQuery.paddingOf(context).bottom),
                      children: [
                        for (var i = 0; i < children.length; i++) Entrance(index: i.clamp(0, 6), child: children[i]),
                      ],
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

/// Foto grande con anillo de la marca, nombre y correo (con su estado).
class _Header extends StatelessWidget {
  const _Header({required this.me, required this.busy, required this.onPhoto});
  final Person me;
  final bool busy;
  final VoidCallback onPhoto;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final verified = me.emailVerified;
    final ok = b.dark ? const Color(0xff4ade80) : context.brand.success;
    final warn = b.dark ? const Color(0xfffbbf24) : const Color(0xffb45309);
    return Column(
      children: [
        Semantics(
          button: true,
          container: true,
          label: me.image == null ? 'Agregar foto de perfil' : 'Cambiar foto de perfil',
          onTap: busy ? null : onPhoto, // excludeSemantics se lleva el del Pressable
          excludeSemantics: true,
          child: Pressable(
            key: const Key('profile-photo'),
            onTap: busy ? null : onPhoto,
            child: SizedBox(
              width: 132,
              height: 132,
              child: Stack(
                clipBehavior: Clip.none,
                children: [
                  Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: b.heroGradient,
                      boxShadow: b.lift,
                    ),
                    child: Container(
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(shape: BoxShape.circle, color: g.canvas),
                      child: Hero(
                        tag: 'me-avatar',
                        child: PersonAvatar(name: me.name, image: me.image, size: 118),
                      ),
                    ),
                  ),
                  Positioned.fill(
                    child: IgnorePointer(
                      child: AnimatedOpacity(
                        opacity: busy ? 1 : 0,
                        duration: const Duration(milliseconds: 220),
                        child: Container(
                          margin: const EdgeInsets.all(7),
                          decoration: const BoxDecoration(shape: BoxShape.circle, color: Color(0x88000000)),
                          child: const Center(
                            child: SizedBox(
                              width: 34,
                              height: 34,
                              child: CircularProgressIndicator(strokeWidth: 3, color: Colors.white),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    right: 2,
                    bottom: 4,
                    child: Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: g.card,
                        border: Border.all(color: g.canvas, width: 3),
                        boxShadow: b.softShadow,
                      ),
                      child: Icon(
                        me.image == null ? Icons.add_a_photo_rounded : Icons.photo_camera_rounded,
                        size: 19,
                        color: b.fill,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text(
          me.name,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, letterSpacing: -0.8, height: 1.15),
        ),
        const SizedBox(height: 8),
        Wrap(
          alignment: WrapAlignment.center,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 6,
          children: [
            Text(
              me.email,
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: g.mutedForeground),
            ),
            if (verified != null)
              Container(
                key: Key(verified ? 'email-verified' : 'email-unverified'),
                padding: const EdgeInsets.fromLTRB(7, 3, 9, 3),
                decoration: BoxDecoration(
                  color: (verified ? ok : warn).withValues(alpha: b.dark ? 0.16 : 0.11),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      verified ? Icons.verified_rounded : Icons.schedule_rounded,
                      size: 15,
                      color: verified ? ok : warn,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      verified ? 'Verificado' : 'Sin confirmar',
                      style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: verified ? ok : warn),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// Correo sin confirmar: para qué sirve y reenviar el enlace.
class _VerifyCard extends StatelessWidget {
  const _VerifyCard({required this.email, required this.busy, required this.sent, required this.onResend});
  final String email;
  final bool busy;
  final bool sent;
  final VoidCallback onResend;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Surface(
      key: const Key('verify-card'),
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(gradient: b.heroGradient, borderRadius: BorderRadius.circular(14)),
                child: Icon(Icons.mark_email_unread_rounded, color: b.fillForeground, size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Confirma tu correo', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 3),
                    Muted(
                      'Te mandamos un enlace a $email. Confirmarlo te permite recuperar tu contraseña si la olvidas.',
                      size: 13.5,
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Swap(
            alignment: Alignment.center,
            child: sent
                ? Row(
                    key: const ValueKey('sent'),
                    children: [
                      Icon(Icons.check_circle_rounded, size: 20, color: b.fill),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Enviado. Revisa tu bandeja de entrada y la carpeta de spam.',
                          style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  )
                : BrandButton(
                    key: const Key('verify-resend'),
                    label: 'Reenviar enlace',
                    icon: Icons.send_rounded,
                    secondary: true,
                    height: 48,
                    busy: busy,
                    onTap: onResend,
                  ),
          ),
        ],
      ),
    );
  }
}

/// Encabezado chico de una sección de ajustes.
class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(6, 28, 6, 10),
    child: Text(
      text.toUpperCase(),
      style: TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w800,
        letterSpacing: 1.4,
        color: context.grays.mutedForeground,
      ),
    ),
  );
}

/// Filas juntas en una tarjeta, separadas por una línea fina.
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Surface(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) Divider(height: 1, indent: 70, endIndent: 16, color: g.border.withValues(alpha: 0.6)),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// Una fila de ajustes: ícono en su cuadro, título, detalle y flecha.
class SettingsRow extends StatelessWidget {
  const SettingsRow({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.danger = false,
    this.chevron = true,
  });
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final bool danger;
  final bool chevron;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final red = b.dark ? const Color(0xffff7a7a) : context.brand.danger;
    final fg = danger ? red : b.softForeground;
    return Semantics(
      button: true,
      label: '$title. $subtitle',
      // La acción va aquí: excludeSemantics se lleva la del InkWell y TalkBack no podría abrirla.
      onTap: onTap,
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(22),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: danger ? red.withValues(alpha: b.dark ? 0.16 : 0.1) : b.soft,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(icon, size: 21, color: fg),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: danger ? red : g.foreground),
                    ),
                    const SizedBox(height: 2),
                    Muted(subtitle, size: 13),
                  ],
                ),
              ),
              if (chevron) Icon(Icons.chevron_right_rounded, color: g.mutedForeground),
            ],
          ),
        ),
      ),
    );
  }
}

/// Tomar foto, elegir de la galería o quitar la actual.
class _PhotoSheet extends StatelessWidget {
  const _PhotoSheet({required this.hasPhoto});
  final bool hasPhoto;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final red = b.dark ? const Color(0xffff7a7a) : context.brand.danger;
    Widget tile(String value, IconData icon, String label, {Color? color}) => Expanded(
      child: Semantics(
        button: true,
        label: label,
        onTap: () => Navigator.pop(context, value), // excludeSemantics se lleva el del Pressable
        excludeSemantics: true,
        child: Pressable(
          key: Key('photo-$value'),
          onTap: () => Navigator.pop(context, value),
          child: Container(
            height: 104,
            decoration: BoxDecoration(
              color: color == null ? b.soft : color.withValues(alpha: b.dark ? 0.16 : 0.09),
              borderRadius: BorderRadius.circular(22),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(icon, size: 28, color: color ?? b.softForeground),
                const SizedBox(height: 8),
                Text(
                  label,
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: color ?? b.softForeground),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            hasPhoto ? 'Tu foto' : 'Agrega tu foto',
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.5),
          ),
          const SizedBox(height: 4),
          const Muted('Solo la ven tú y las personas de tus organizaciones.', size: 13.5),
          const SizedBox(height: 16),
          Row(
            children: [
              tile('camera', Icons.photo_camera_rounded, 'Tomar foto'),
              const SizedBox(width: 10),
              tile('gallery', Icons.photo_library_rounded, 'Galería'),
              if (hasPhoto) ...[
                const SizedBox(width: 10),
                tile('remove', Icons.delete_outline_rounded, 'Quitar', color: red),
              ],
            ],
          ),
        ],
      ),
    );
  }
}
