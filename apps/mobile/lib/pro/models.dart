// Lo que ve el profesional: su inicio, sus clientes y los hilos con la IA.
// La API de la IA (docs/API-IA.md) aún no está aprobada: estos tipos son el contrato de la UI y las
// implementaciones reales los llenarán sin tocar las pantallas.

/// Qué se arma con la IA.
enum DraftKind { routine, diet, adjustment }

/// Una fila del borrador: un ejercicio o un alimento.
class DraftRow {
  const DraftRow({required this.id, required this.name, required this.amount, this.note, this.kcal});

  /// Estable entre versiones: así se sabe qué fila cambió.
  final String id;
  final String name;

  /// "3 × 10", "1/2 taza"…
  final String amount;

  /// Lo que va debajo del nombre (grupo muscular, porción casera, "en vez de…").
  final String? note;

  /// Solo en dietas.
  final int? kcal;

  DraftRow copyWith({String? name, String? amount, String? note, int? kcal}) => DraftRow(
    id: id,
    name: name ?? this.name,
    amount: amount ?? this.amount,
    note: note ?? this.note,
    kcal: kcal ?? this.kcal,
  );

  @override
  bool operator ==(Object other) =>
      other is DraftRow &&
      other.id == id &&
      other.name == name &&
      other.amount == amount &&
      other.note == note &&
      other.kcal == kcal;

  @override
  int get hashCode => Object.hash(id, name, amount, note, kcal);
}

/// Un día de la rutina o una comida de la dieta.
class DraftSection {
  const DraftSection({required this.title, required this.rows, this.trailing});
  final String title;

  /// "45 min", "385 kcal"…
  final String? trailing;
  final List<DraftRow> rows;
}

/// Calorías y macros de una dieta (de las Tablas Peruanas).
class DietTotals {
  const DietTotals({required this.kcal, required this.protein, required this.carbs, required this.fat});
  final int kcal;
  final int protein;
  final int carbs;
  final int fat;
}

/// Una versión del borrador. La IA (o el profesional) crea una nueva por cada cambio.
class DraftVersion {
  const DraftVersion({required this.title, required this.sections, this.why, this.totals, this.complete = true});
  final String title;

  /// "Por qué así", escrito por la IA.
  final String? why;
  final List<DraftSection> sections;
  final DietTotals? totals;

  /// `false` mientras la IA todavía la está armando (las secciones que faltan van como esqueleto).
  final bool complete;

  Iterable<DraftRow> get rows => sections.expand((s) => s.rows);

  DraftRow? row(String id) {
    for (final r in rows) {
      if (r.id == id) return r;
    }
    return null;
  }

  /// Reemplaza la fila [id] (editar tocando).
  DraftVersion replace(String id, DraftRow Function(DraftRow) change) => DraftVersion(
    title: title,
    why: why,
    totals: totals,
    complete: complete,
    sections: [
      for (final s in sections)
        DraftSection(title: s.title, trailing: s.trailing, rows: [for (final r in s.rows) r.id == id ? change(r) : r]),
    ],
  );
}

/// Un borrador versionado. Lo cambiado es la diferencia entre las dos últimas versiones y
/// "Deshacer" quita la última: la API solo tiene que mandar versiones.
class Draft {
  const Draft({required this.kind, required this.clientName, required this.versions});
  final DraftKind kind;

  /// Quién lo recibirá ("Sofía"). Mientras no se apruebe, no lo ve.
  final String clientName;
  final List<DraftVersion> versions;

  DraftVersion get current => versions.last;
  DraftVersion? get previous => versions.length > 1 ? versions[versions.length - 2] : null;
  bool get canUndo => versions.length > 1;

  /// Las filas que cambiaron en la última versión, con lo que había antes.
  Map<String, DraftRow> get changed {
    final before = previous;
    if (before == null) return const {};
    return {
      for (final r in current.rows)
        if (before.row(r.id) case final old? when old != r) r.id: old,
    };
  }

  Draft push(DraftVersion v) => Draft(kind: kind, clientName: clientName, versions: [...versions, v]);

  Draft undo() => canUndo ? Draft(kind: kind, clientName: clientName, versions: versions.sublist(0, versions.length - 1)) : this;
}

/// Lo que la IA usará de la ficha del cliente, y lo que falta.
class ContextNeeds {
  const ContextNeeds({required this.facts, this.question});
  final List<String> facts;
  final AiQuestion? question;
}

/// Una pregunta de la IA con respuestas para tocar.
class AiQuestion {
  const AiQuestion({required this.text, required this.options});
  final String text;
  final List<String> options;
}

/// El pedido libre, ya entendido: para quién, qué y el contexto.
class ParsedRequest {
  const ParsedRequest({
    required this.clientId,
    required this.clientName,
    required this.kind,
    required this.text,
    this.days,
    this.context,
  });
  final String clientId;
  final String clientName;
  final DraftKind kind;

  /// Lo que se pidió, tal cual.
  final String text;

  /// "3 · lun, mié, vie".
  final String? days;

  /// "De pie todo el día · prefiere máquinas".
  final String? context;
}

/// Lo que va llegando mientras la IA arma o corrige: texto que se escribe solo y versiones.
sealed class AiEvent {
  const AiEvent();
}

/// Un trozo de la respuesta (streaming).
class AiText extends AiEvent {
  const AiText(this.chunk);
  final String chunk;
}

/// Qué está haciendo ("Armando el Día B · 61 de 194 ejercicios sirven").
class AiStatus extends AiEvent {
  const AiStatus(this.text);
  final String text;
}

/// Una versión del borrador (parcial o completa).
class AiDraft extends AiEvent {
  const AiDraft(this.version);
  final DraftVersion version;
}

/// Una propuesta de la IA que espera aprobación (ajuste, pedido del cliente, dieta).
class Proposal {
  const Proposal({
    required this.id,
    required this.kind,
    required this.clientName,
    required this.clientInitials,
    required this.plan,
    required this.reason,
    required this.before,
    required this.after,
    required this.age,
  });
  final String id;

  /// "Ajuste", "Pedido de cambio", "Dieta".
  final String kind;
  final String clientName;
  final String clientInitials;

  /// "Torso / Pierna 4 días".
  final String plan;

  /// En una línea, por qué.
  final String reason;
  final String before;
  final String after;

  /// "hace 2 h".
  final String age;
}

/// Alguien del catálogo que quiere entrenar con el profesional.
class JoinRequest {
  const JoinRequest({required this.id, required this.name, required this.initials, required this.summary});
  final String id;
  final String name;
  final String initials;
  final String summary;
}

/// Un cliente que necesita atención, con cuánto lleva así.
class Attention {
  const Attention({required this.clientId, required this.name, required this.since, required this.reason, this.urgent = false});
  final String clientId;
  final String name;

  /// "9 d", "mar".
  final String since;
  final String reason;
  final bool urgent;
}

/// Algo que la IA sugiere armar ("Sofía no tiene plan").
class Idea {
  const Idea({required this.clientId, required this.initials, required this.text, required this.action, required this.request});
  final String clientId;
  final String initials;
  final String text;
  final String action;

  /// El pedido que llena al tocarla.
  final String request;
}

class ProHome {
  const ProHome({
    required this.firstName,
    required this.ideas,
    required this.proposals,
    required this.requests,
    required this.attention,
  });
  final String firstName;
  final List<Idea> ideas;
  final List<Proposal> proposals;
  final List<JoinRequest> requests;
  final List<Attention> attention;
}

enum ClientState { proposal, attention, noPlan, onTrack }

class ClientRow {
  const ClientRow({required this.id, required this.name, required this.initials, required this.detail, required this.state});
  final String id;
  final String name;
  final String initials;
  final String detail;
  final ClientState state;
}

class Conversation {
  const Conversation({
    required this.clientId,
    required this.name,
    required this.initials,
    required this.last,
    required this.when,
    this.unread = 0,
  });
  final String clientId;
  final String name;
  final String initials;
  final String last;
  final String when;
  final int unread;
}

/// Un mensaje del hilo con el cliente.
class ChatLine {
  const ChatLine({required this.mine, required this.text, required this.time});
  final bool mine;
  final String text;
  final String time;
}

class LibraryItem {
  const LibraryItem({required this.name, required this.detail});
  final String name;
  final String detail;
}
