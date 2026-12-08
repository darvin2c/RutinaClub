import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'core/theme/app_theme.dart';
import 'models/org.dart';
import 'state/session.dart';
import 'ui/auth/auth_screens.dart';
import 'ui/food/food_tab.dart';
import 'ui/food/photo_screen.dart';
import 'ui/messages/messages_tab.dart';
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

typedef InviteArgs = ({String id, String email});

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
      GoRoute(path: '/cargando', builder: (_, _) => const Scaffold(body: Center(child: CircularProgressIndicator()))),
      GoRoute(path: '/entrar', builder: (_, _) => const LoginScreen()),
      GoRoute(
        path: '/entrar-invitacion',
        builder: (_, s) {
          final a = s.extra as InviteArgs?;
          return LoginScreen(invitationId: a?.id, email: a?.email);
        },
      ),
      GoRoute(
        path: '/crear-cuenta',
        builder: (_, s) {
          final a = s.extra as InviteArgs?;
          return SignUpScreen(invitationId: a?.id, email: a?.email);
        },
      ),
      GoRoute(path: '/invitacion', builder: (_, s) => InvitationScreen(initial: s.uri.queryParameters['codigo'])),
      GoRoute(path: '/perfil', builder: (_, _) => const ProfileScreen()),
      GoRoute(path: '/entreno/sesion/:dayId', builder: (_, s) => SessionScreen(dayId: s.pathParameters['dayId']!)),
      GoRoute(path: '/comer/foto', builder: (_, _) => const PhotoScreen()),
      GoRoute(path: '/progreso/checkin', builder: (_, _) => const CheckinScreen()),
      ShellRoute(
        builder: (context, state, child) => HomeShell(location: state.matchedLocation, child: child),
        routes: [
          GoRoute(path: '/hoy', pageBuilder: (_, _) => const NoTransitionPage(child: TodayScreen())),
          GoRoute(path: '/entreno', pageBuilder: (_, _) => const NoTransitionPage(child: WorkoutTab())),
          GoRoute(path: '/comer', pageBuilder: (_, _) => const NoTransitionPage(child: FoodTab())),
          GoRoute(path: '/progreso', pageBuilder: (_, _) => const NoTransitionPage(child: ProgressTab())),
          GoRoute(path: '/mensajes', pageBuilder: (_, _) => const NoTransitionPage(child: MessagesTab())),
        ],
      ),
    ],
  );
  ref.onDispose(router.dispose);
  return router;
});

/// La marca de la organización activa (o la de fábrica sin sesión).
final brandProvider = Provider<Brand>((ref) => ref.watch(activeMembershipProvider)?.org.brand ?? Brand.fallback);

class EasyGymApp extends ConsumerWidget {
  const EasyGymApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final brand = ref.watch(brandProvider);
    return MaterialApp.router(
      title: 'easyGym',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(brand),
      locale: const Locale('es', 'PE'),
      supportedLocales: const [Locale('es', 'PE'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      routerConfig: ref.watch(routerProvider),
    );
  }
}
