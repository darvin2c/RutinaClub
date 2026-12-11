import 'models.dart';

/// Lo del profesional que vive en la API (inicio, clientes, mensajes, biblioteca).
abstract interface class ProRepository {
  Future<ProHome> home();
  Future<List<ClientRow>> clients();
  Future<List<Conversation>> conversations();
  Future<List<ChatLine>> chat(String clientId);
  Future<List<LibraryItem>> library();

  /// Aprueba una propuesta: el cliente la ve desde ahora.
  Future<void> approve(String proposalId);

  /// La descarta: el cliente nunca la ve.
  Future<void> discard(String proposalId);

  /// Acepta (o no) a quien pidió entrenar desde el catálogo.
  Future<void> answerRequest(String requestId, {required bool accept});
}

/// La IA: entiende el pedido, dice qué usará de la ficha, arma el borrador y lo corrige.
abstract interface class AiRepository {
  /// Desarma un pedido libre en para quién, qué y contexto. `null` si no entendió para quién.
  Future<ParsedRequest?> parse(String text);

  Future<ContextNeeds> context(ParsedRequest request);

  /// Arma el borrador con la respuesta a la pregunta de la IA (si hubo).
  Stream<AiEvent> generate(ParsedRequest request, {String? answer});

  /// Corrige el borrador según lo que se pidió en el hilo.
  Stream<AiEvent> revise(Draft draft, String instruction);

  /// La sugerencia de respuesta a un cliente (nunca se envía sola).
  Stream<AiEvent> suggestReply(String clientId);

  /// Parecidos del catálogo para cambiar una fila (editar tocando).
  Future<List<String>> alternatives(Draft draft, DraftRow row);

  /// La nota que leerá el cliente al recibir el plan (la redacta la IA; el profesional la edita).
  Future<String> note(Draft draft);

  /// Asigna el borrador aprobado: desde aquí el cliente lo ve.
  Future<void> assign(Draft draft, {required DateTime start, required String note});
}

/// El dictado: convierte la voz en texto que se va escribiendo.
abstract interface class Dictation {
  Stream<String> listen();
}
