import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'core/theme/app_theme.dart';
import 'models/org.dart';
import 'state/session.dart';
import 'ui/boot_screen.dart';
import 'ui/auth/auth_screens.dart';
import 'ui/food/food_tab.dart';
import 'ui/food/photo_screen.dart';
import 'ui/messages/messages_tab.dart';
import 'ui/profile/account_screens.dart';
import 'ui/profile/profile_screen.dart';
import 'ui/progress/progress_tab.dart';
import 'ui/shell.dart';
import 'ui/today/today_screen.dart';
import 'ui/workout/session_screen.dart';
import 'ui/workout/workout_tab.dart';

/// Avisa al router cuando cambia la sesión (entrar, salir).
class _SessionListenable extends ChangeNotifier {
  _SessionListenable(Ref ref) {
    ref.listen(sessionProvider.select((s) => s.status), (_, _) => notifyListeners());
  }
}

/// Pantallas de entrada: la nueva entra deslizándose y aparece SOBRE la anterior, que sigue a la
/// vista y se corre un poco; nunca hay un cuadro vacío entre las dos.
CustomTransitionPage<void> _authPage(GoRouterState s, Widget child) => CustomTransitionPage<void>(
  key: s.pageKey,
  child: child,
  transitionDuration: const Duration(milliseconds: 420),
  reverseTransitionDuration: const Duration(milliseconds: 340),
  transitionsBuilder: (context, animation, secondary, child) {
    final reduced = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (reduced) return FadeTransition(opacity: animation, child: child);
    final inCurve = CurvedAnimation(parent: animation, curve: Curves.easeOutCubic, reverseCurve: Curves.easeInCubic);
    final outCurve = CurvedAnimation(parent: secondary, curve: Curves.easeOutCubic, reverseCurve: Curves.easeInCubic);
    return SlideTransition(
      position: Tween(begin: Offset.zero, end: const Offset(-0.08, 0)).animate(outCurve),
      child: SlideTransition(
        position: Tween(begin: const Offset(0.14, 0), end: Offset.zero).animate(inCurve),
        child: FadeTransition(
          opacity: CurvedAnimation(parent: animation, curve: const Interval(0, 0.45, curve: Curves.easeOut)),
          child: child,
        ),
      ),
    );
  },
);

final routerProvider = Provider<GoRouter>((ref) {
  final refresh = _SessionListenable(ref);
  const publicPaths = ['/entrar', '/crear-cuenta', '/invitacion', '/entrar-invitacion'];
  final router = GoRouter(
    initialLocation: '/hoy',
    refreshListenable: refresh,
    redirect: (context, state) {
      final status = ref.read(sessionProvider).status;
      final path = state.matchedLocation;
      if (status == SessionStatus.loading) return path == '/cargando' ? null : '/cargando';
      final isPublic = publicPaths.contains(path);
      if (status == SessionStatus.signedOut) return isPublic ? null : '/entrar';
      if (path == '/cargando' || path == '/entrar' || path == '/crear-cuenta' || path == '/entrar-invitacion') return '/hoy';
      return null;
    },
    routes: [
      GoRoute(path: '/cargando', builder: (_, _) => const BootScreen()),
      GoRoute(
        path: '/entrar',
        pageBuilder: (_, s) => _authPage(s, LoginScreen(email: s.extra is String ? s.extra as String : null)),
      ),
      GoRoute(
        path: '/entrar-invitacion',
        pageBuilder: (_, s) => _authPage(s, LoginScreen(invitation: s.extra as PublicInvitation?)),
      ),
      GoRoute(
        path: '/crear-cuenta',
        pageBuilder: (_, s) => _authPage(s, SignUpScreen(invitation: s.extra as PublicInvitation?)),
      ),
      GoRoute(
        path: '/invitacion',
        pageBuilder: (_, s) => _authPage(s, InvitationScreen(initial: s.uri.queryParameters['codigo'])),
      ),
      GoRoute(path: '/perfil', builder: (_, _) => const ProfileScreen()),
      GoRoute(path: '/perfil/contrasena', pageBuilder: (_, s) => _authPage(s, const PasswordScreen())),
      GoRoute(path: '/perfil/sesiones', pageBuilder: (_, s) => _authPage(s, const SessionsScreen())),
      GoRoute(path: '/perfil/eliminar', pageBuilder: (_, s) => _authPage(s, const DeleteAccountScreen())),
      GoRoute(
        path: '/entreno/sesion/:dayId',
        // Fundido: la malla de la tarjeta de Hoy vuela (Hero) hasta la cabecera de la sesión.
        pageBuilder: (_, s) => CustomTransitionPage(
          key: s.pageKey,
          transitionDuration: const Duration(milliseconds: 650),
          reverseTransitionDuration: const Duration(milliseconds: 450),
          // Limpio: primero un fondo liso tapa Hoy (sin fantasmas de las dos pantallas), la malla
          // vuela por encima y recién cuando aterriza entra el contenido de la sesión.
          transitionsBuilder: (context, a, _, child) => Stack(
            children: [
              Positioned.fill(
                child: FadeTransition(
                  opacity: CurvedAnimation(
                    parent: a,
                    curve: const Interval(0, 0.3, curve: Curves.easeOut),
                  ),
                  child: ColoredBox(color: BrandColors.read(context).grays.canvas),
                ),
              ),
              FadeTransition(
                opacity: CurvedAnimation(
                  parent: a,
                  curve: const Interval(0.6, 1, curve: Curves.easeOut),
                ),
                child: SlideTransition(
                  position: Tween(begin: const Offset(0, 0.03), end: Offset.zero).animate(
                    CurvedAnimation(
                      parent: a,
                      curve: const Interval(0.6, 1, curve: Curves.easeOutCubic),
                    ),
                  ),
                  child: child,
                ),
              ),
            ],
          ),
          child: SessionScreen(dayId: s.pathParameters['dayId']!),
        ),
      ),
      GoRoute(path: '/comer/foto', builder: (_, _) => const PhotoScreen()),
      GoRoute(path: '/progreso/checkin', builder: (_, _) => const CheckinScreen()),
      ShellRoute(
        builder: (context, state, child) => HomeShell(location: state.matchedLocation, child: child),
        routes: [
          GoRoute(
            path: '/hoy',
            pageBuilder: (_, _) => const NoTransitionPage(child: TodayScreen()),
          ),
          GoRoute(
            path: '/entreno',
            pageBuilder: (_, _) => const NoTransitionPage(child: WorkoutTab()),
          ),
          GoRoute(
            path: '/comer',
            pageBuilder: (_, _) => const NoTransitionPage(child: FoodTab()),
          ),
          GoRoute(
            path: '/progreso',
            pageBuilder: (_, _) => const NoTransitionPage(child: ProgressTab()),
          ),
          GoRoute(
            path: '/mensajes',
            pageBuilder: (_, _) => const NoTransitionPage(child: MessagesTab()),
          ),
        ],
      ),
    ],
  );
  ref.onDispose(router.dispose);
  return router;
});

/// La marca de la organización activa (o la de fábrica sin sesión). Mientras se ve una invitación,
/// la de quien invita.
final brandProvider = Provider<Brand>(
  (ref) => ref.watch(invitationBrandProvider) ?? ref.watch(activeMembershipProvider)?.org.brand ?? Brand.fallback,
);

class EasyGymApp extends ConsumerWidget {
  const EasyGymApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final brand = ref.watch(brandProvider);
    // Barra de estado transparente: el halo y la malla de la marca suben hasta arriba.
    SystemChrome.setSystemUIOverlayStyle(
      SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: brand.dark ? Brightness.light : Brightness.dark,
        statusBarBrightness: brand.dark ? Brightness.dark : Brightness.light,
      ),
    );
    return MaterialApp.router(
      title: 'easyGym',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(brand),
      // El cambio de organización recorre la paleta completa (claro ↔ oscuro incluido).
      themeAnimationDuration: const Duration(milliseconds: 650),
      themeAnimationCurve: Curves.easeInOutCubic,
      locale: const Locale('es', 'PE'),
      supportedLocales: const [Locale('es', 'PE'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      routerConfig: ref.watch(routerProvider),
    );
  }
}
