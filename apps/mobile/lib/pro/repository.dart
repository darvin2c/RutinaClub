import '../models/diet.dart';
import 'ai_thread.dart';
import 'library.dart';
import 'threads.dart';
import 'models.dart';

/// Lo del profesional que vive en la API (inicio, clientes, mensajes, biblioteca).
abstract interface class ProRepository {
  Future<ProHome> home();
  Future<List<ClientRow>> clients();
  Future<List<Conversation>> conversations();
  Future<List<ChatLine>> chat(String clientId);

  /// Le escribe al cliente (el hilo de mensajes de siempre).
  /// Con [suggestionId] si sale de la respuesta sugerida, y [suggestionEdited] si se cambió.
  Future<void> sendMessage(String clientId, String text, {String? suggestionId, bool suggestionEdited = false});
  Future<List<LibraryItem>> library();

  /// Alimentos de las Tablas Peruanas (y las recetas del espacio): [q] sin importar tildes;
  /// de a una página, con [cursor] para la siguiente.
  Future<LibraryPage<Food>> foods(String q, {String? cursor});

  /// Las plantillas del espacio: rutinas y dietas sin cliente, con todo su contenido.
  Future<List<LibraryTemplate>> templates();

  /// Le cambia el nombre (`PATCH /api/routines/:id` o `/api/diets/:id`, de 1 a 120 caracteres).
  Future<LibraryTemplate> renameTemplate(LibraryTemplate t, String name);

  /// Una plantilla aparte, «… (copia)», con el mismo contenido (`POST …/:id/duplicate`).
  Future<LibraryTemplate> duplicateTemplate(LibraryTemplate t);

  /// La borra de la biblioteca (`DELETE …/:id`). Los planes que salieron de ella no cambian.
  Future<void> deleteTemplate(LibraryTemplate t);

  /// Los hilos con la IA que siguen abiertos (borrador sin aprobar, esperando al cliente o a medias),
  /// el más reciente primero.
  Future<List<OpenThread>> openThreads();

  /// Descarta un hilo abierto (`DELETE /api/ai/threads/:id`): deja de estar «para retomar» y su borrador no
  /// llega a nadie. 409 `APPROVED` si ya se aprobó.
  Future<void> discardThread(String threadId);

  /// Una propuesta entera: por qué, en qué se basa y qué cambia.
  Future<Proposal> proposal(String proposalId);

  /// Aprueba una propuesta: el cliente la ve desde ahora, con [clientNote] si se cambió la nota.
  /// Con la misma [key] se puede repetir sin aplicarla dos veces. 409 con `EXPIRED`,
  /// `SUPERSEDED`, `SAFETY_BLOCK` o `NOT_PENDING` si ya no se puede.
  Future<ProposalOutcome> approve(String proposalId, {String? clientNote, required String key});

  /// La descarta: el cliente nunca la ve. [reason]: `no_aplica`, `ya_lo_hice` u `otro`.
  Future<ProposalOutcome> discard(String proposalId, {String reason = 'no_aplica', String? note});

  /// Para cambiarla antes de aprobar: abre un hilo de ajuste con la propuesta como borrador.
  Future<String> editProposal(String proposalId);
}

/// La IA: entiende el pedido, abre un hilo por cliente y tarea, y arma y corrige el borrador ahí.
/// Todo lo que pasa en el hilo llega por [watch]; las acciones devuelven lo mínimo y el resto
/// llega como evento (el mismo para el repositorio real y el de muestra).
abstract interface class AiRepository {
  /// Desarma un pedido libre en para quién, qué y contexto. `null` si no entendió para quién.
  Future<ParsedRequest?> parse(String text);

  /// Abre el hilo y arranca: la IA dice qué usará de la ficha, pregunta lo que falta o arma.
  Future<AiSnapshot> create(ParsedRequest request);

  /// «Varios clientes»: un hilo por cliente con el mismo pedido (`POST /api/ai/threads/batch`), que se
  /// arman en cola de a uno y se aprueban aparte.
  Future<List<AiThreadInfo>> createBatch(DraftKind kind, List<String> clientIds, String request);

  /// El hilo como está: para volver a él o ponerse al día.
  Future<AiSnapshot> load(String threadId);

  /// Lo que pasa en el hilo, en vivo. Reconecta solo; se deja de escuchar cancelando.
  Stream<AiThreadEvent> watch(String threadId);

  /// Un mensaje del profesional: un pedido de cambio o la respuesta a una pregunta ([field] y
  /// [value] de la opción tocada). La respuesta de la IA llega por [watch]; [runId] es la corrida
  /// que la arma.
  Future<({AiMsg message, String? runId})> send(String threadId, String body, {String? field, Object? value});

  /// Detiene lo que la IA está haciendo; no crea versión.
  Future<void> cancel(String threadId, String runId);

  /// "Le pregunto": la pregunta va al cliente y el hilo espera su respuesta.
  Future<void> askClient(String clientId, String field);

  /// Parecidos del catálogo para cambiar una fila (editar tocando).
  Future<List<Alternative>> alternatives(String draftId, String rowId);

  /// Edita una fila sobre la versión [version] (si cambió, `VERSION_CHANGED`).
  Future<DraftVersion> editRow(String draftId, int version, String rowId, DraftEdit edit);

  /// Vuelve a la versión anterior, como una versión nueva.
  Future<DraftVersion> undo(String draftId, int version);

  /// Cambia el borrador a mano (quitar, agregar, mover, días y comidas) sobre la versión [version], sin la IA.
  Future<DraftVersion> change(String draftId, int version, DraftKind kind, DraftOp op);

  /// El catálogo entero del espacio con [q] (vacío: todo), con lo que no le conviene al cliente al final.
  Future<List<Alternative>> searchCatalog(String draftId, String q);

  /// Para editar el plan que el cliente ya tiene: el hilo de ajuste abierto o uno nuevo, sin pedido (su v1 es el
  /// plan tal cual). Devuelve el id del hilo.
  Future<String> editPlan(String clientId, DraftKind kind);

  /// Para editar a mano una plantilla de la biblioteca (`POST /api/routines|diets/:id/edit`): retoma la edición
  /// abierta o abre una cuya v1 es la plantilla tal cual. Al aprobar se guarda en el sitio. Devuelve el id del hilo.
  Future<String> editTemplate(String templateId, DraftKind kind, {required String name});

  /// La nota que leerá el cliente al recibir el plan (la redacta la IA; el profesional la edita).
  Future<String> note(String threadId);

  /// Asigna la versión [version]: desde aquí el cliente la ve. Con la misma [key], repetir no
  /// asigna dos veces. Devuelve el mensaje de "asignado" del hilo.
  Future<AiMsg> approve(String threadId, {required int version, required DateTime start, required String note, required String key});

  /// El profesional acepta una advertencia que se puede pasar por alto, con su motivo (queda registrado).
  Future<void> acceptWarning(String draftId, SafetyNote warning, {required String reason});

  /// La respuesta que sugiere al último mensaje del cliente (nunca se envía sola). `null` si el
  /// último mensaje no es suyo o ya tiene respuesta.
  Future<ReplySuggestion?> suggestion(String clientId);
}

/// El dictado: convierte la voz en texto que se va escribiendo. El stream termina cuando la
/// persona deja de hablar; si no se puede escuchar, falla con un [DictationException].
abstract interface class Dictation {
  Stream<String> listen();
}

/// Por qué no se pudo dictar: cada caso tiene su salida en la hoja de dictado.
enum DictationProblem {
  /// Sin permiso del micrófono.
  permission,

  /// El teléfono no tiene reconocimiento de voz.
  unavailable,

  /// Escuchó, pero no entendió palabras (silencio o ruido).
  noSpeech,

  /// El reconocimiento necesita internet y no hay.
  network,
  other,
}

class DictationException implements Exception {
  const DictationException(this.problem);
  final DictationProblem problem;

  @override
  String toString() => 'DictationException($problem)';
}
