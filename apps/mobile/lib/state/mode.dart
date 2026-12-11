import '../models/org.dart';

/// Qué app ve la persona. Una sola app: el modo sale del espacio activo.
enum AppMode {
  /// Dueño, administrador, entrenador o nutricionista: arma planes con la IA y los aprueba.
  professional,

  /// Cliente de un gym o de un profesional: ve y cumple su plan.
  client,

  /// Entrena por su cuenta: la IA hace de entrenador, sin profesional que apruebe.
  direct,

  /// Con cuenta pero sin espacio todavía (espera una invitación o elige cómo empezar).
  none,
}

/// El modo de [active], el espacio elegido. Es la única función que mira roles: el resto de la app
/// pregunta por el modo.
///
/// El usuario directo tiene su espacio `personal`, donde es cliente y la IA hace de profesional
/// (docs/API-IA.md, D15). Mientras la API no crea ese espacio, [direct] (guardado en el teléfono al
/// elegir "por mi cuenta") hace lo mismo para quien aún no tiene ninguno.
AppMode modeOf(Membership? active, {bool direct = false}) {
  if (active != null) {
    if (active.isStaff) return AppMode.professional;
    return active.org.kind == 'personal' ? AppMode.direct : AppMode.client;
  }
  return direct ? AppMode.direct : AppMode.none;
}

extension AppModeHome on AppMode {
  /// Donde abre la app en este modo.
  String get home => switch (this) {
    AppMode.professional => '/pro',
    AppMode.direct => '/directo',
    AppMode.client || AppMode.none => '/hoy',
  };

  /// [path] pertenece a la app de este modo (lo común, como el perfil o los avisos, vale en todos).
  bool owns(String path) {
    bool under(String root) => path == root || path.startsWith('$root/');
    final pro = under('/pro');
    final direct = under('/directo');
    final client = const ['/hoy', '/entreno', '/comer', '/progreso', '/mensajes'].any(under);
    return switch (this) {
      AppMode.professional => !client && !direct,
      AppMode.direct => !client && !pro,
      AppMode.client || AppMode.none => !pro && !direct,
    };
  }
}

/// Cómo empieza alguien que no llegó con una invitación.
enum StartPath {
  /// Entrenador o nutricionista independiente: crea su espacio y arma planes con la IA.
  professional,

  /// Dueño de un gym: crea la organización; su equipo arma los planes.
  gym,

  /// Entrena por su cuenta: la IA hace de entrenador.
  direct,
}
