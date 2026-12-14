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
/// (docs/API-IA.md, D15). La API lo crea al terminar la ficha y el filtro de salud; mientras tanto,
/// [direct] (guardado en el teléfono al elegir "por mi cuenta") lo deja en ese camino: su inicio es
/// la ficha guiada, no un espacio a medias.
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

  /// [path] pertenece a la app de este modo (lo común, como el perfil, los avisos o el perfil de
  /// un profesional del catálogo, vale en todos).
  bool owns(String path) {
    bool under(String root) => path == root || path.startsWith('$root/');
    final pro = under('/pro');
    // Solo el usuario directo: su entrenador IA y el catálogo como pestaña.
    final direct = const ['/directo', '/profesionales', '/entrenador'].any(under);
    // Lo de quien entrena (cliente o directo): su plan, su comida y su avance.
    final member = const ['/hoy', '/entreno', '/comer', '/progreso'].any(under);
    // Mensajes con su profesional: el directo no tiene uno.
    final chat = under('/mensajes');
    return switch (this) {
      AppMode.professional => !member && !chat && !direct,
      AppMode.direct => !pro && !chat,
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

/// Cómo empieza, con lo que pide la API para cada camino (docs/API-IA.md §2.2).
sealed class Start {
  const Start();
  StartPath get path;
}

/// Su espacio de profesional independiente. [disciplines]: `training` y/o `nutrition`.
class StartProfessional extends Start {
  const StartProfessional({required this.spaceName, required this.disciplines, this.brandColor});
  final String spaceName;
  final List<String> disciplines;

  /// El color de su espacio (`#rrggbb`); sin él, el naranja de Rutina Club.
  final String? brandColor;
  @override
  StartPath get path => StartPath.professional;
}

/// La organización: nombre y distrito.
class StartGym extends Start {
  const StartGym({required this.name, required this.district, this.brandColor});
  final String name;
  final String district;

  /// El color del gym (`#rrggbb`); sin él, el naranja de Rutina Club. Se cambia después en el panel, en Marca.
  final String? brandColor;
  @override
  StartPath get path => StartPath.gym;
}

/// Por su cuenta: primero la ficha guiada; la API crea su espacio al terminarla.
class StartDirect extends Start {
  const StartDirect();
  @override
  StartPath get path => StartPath.direct;
}

/// Las disciplinas de un profesional, como las nombra la app.
const disciplineLabels = {'training': 'Entrenamiento', 'nutrition': 'Nutrición'};
