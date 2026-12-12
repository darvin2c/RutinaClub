import '../models/json.dart';

/// En qué quedó un hilo con la IA que sigue abierto (para retomarlo desde Inicio).
enum OpenThreadState {
  /// Hay un borrador listo para revisar y aprobar.
  draftReady,

  /// La IA le preguntó algo al cliente y espera su respuesta.
  waitingClient,

  /// Empezó pero todavía no hay borrador (faltó un dato, se canceló…).
  unfinished,
}

/// Un hilo abierto de `GET /api/ai/threads` (`open` o `waiting_client`).
class OpenThread {
  const OpenThread({
    required this.id,
    required this.title,
    required this.clientName,
    required this.state,
    required this.lastActivityAt,
    this.diet = false,
    this.adjust = false,
    this.version = 0,
  });

  factory OpenThread.fromJson(Json j) {
    final client = j['client'] is Map ? asJson(j['client']) : null;
    final draft = j['draft'] is Map ? asJson(j['draft']) : null;
    final kind = str(j['kind']) ?? 'routine';
    final version = (draft?['currentVersion'] as num?)?.toInt() ?? 0;
    return OpenThread(
      id: str(j['id']) ?? '',
      title: str(j['title']) ?? '',
      clientName: client == null ? '' : str(client['name']) ?? '',
      diet: kind.contains('diet'),
      adjust: kind.startsWith('adjust_'),
      version: version,
      state: str(j['status']) == 'waiting_client'
          ? OpenThreadState.waitingClient
          : version > 0
          ? OpenThreadState.draftReady
          : OpenThreadState.unfinished,
      lastActivityAt: parseDate(j['lastActivityAt']) ?? DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  final String id;

  /// «Rutina para Sofía».
  final String title;
  final String clientName;
  final bool diet;

  /// Un ajuste del plan que ya tiene (`adjust_*`).
  final bool adjust;

  /// La versión actual del borrador (0: sin borrador).
  final int version;
  final OpenThreadState state;
  final DateTime lastActivityAt;

  String get clientFirstName => clientName.split(' ').first;

  /// Lo que falta, en corto: «Borrador listo para revisar», «Esperando a Sofía», «Sin terminar».
  String get stateLabel => switch (state) {
    OpenThreadState.draftReady => version > 1 ? 'Borrador listo · versión $version' : 'Borrador listo para revisar',
    OpenThreadState.waitingClient => clientName.isEmpty ? 'Esperando al cliente' : 'Esperando a $clientFirstName',
    OpenThreadState.unfinished => 'Sin terminar',
  };
}
