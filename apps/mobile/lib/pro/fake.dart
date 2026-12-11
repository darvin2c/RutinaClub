import 'dart:async';

import 'models.dart';
import 'repository.dart';

// Implementaciones falsas y deterministas (sin azar ni reloj propio) mientras la API de la IA no
// está aprobada. Cuentan la misma historia que el prototipo (apps/prototipo-ia, rama prototipo-ia):
// Karla en Gym Titan, Sofía sin plan, la rodilla de Lucía y la dieta de Milagros.

/// Escribe [text] de a palabras, como llega una respuesta en streaming.
Stream<AiEvent> typed(String text, Duration pace) async* {
  final words = text.split(' ');
  for (var i = 0; i < words.length; i++) {
    if (pace > Duration.zero) await Future<void>.delayed(pace);
    yield AiText(i == 0 ? words[i] : ' ${words[i]}');
  }
}

class FakeProRepository implements ProRepository {
  FakeProRepository({this.firstName = 'Karla'});
  final String firstName;
  final _done = <String>{};

  static const proposals = [
    Proposal(
      id: 'p-lucia-rodilla',
      kind: 'Ajuste',
      clientName: 'Lucía Fernández',
      clientInitials: 'LF',
      plan: 'Torso / Pierna 4 días',
      reason: 'No completó la sentadilla 2 semanas y reportó dolor de rodilla.',
      before: 'Sentadilla con barra 4 × 8',
      after: 'Prensa de piernas 3 × 10',
      age: 'hace 2 h',
    ),
    Proposal(
      id: 'p-lucia-barra',
      kind: 'Pedido de cambio',
      clientName: 'Lucía Fernández',
      clientInitials: 'LF',
      plan: 'Hoy · Torso 2',
      reason: '«Hoy entreno en casa, no tengo barra.» Cambian solo los dos ejercicios de polea.',
      before: 'Jalón al pecho 4 × 10',
      after: 'Remo con mancuerna 4 × 10',
      age: 'hace 12 min',
    ),
    Proposal(
      id: 'p-renzo-dieta',
      kind: 'Dieta',
      clientName: 'Renzo Castillo',
      clientInitials: 'RC',
      plan: 'Volumen 2600 kcal',
      reason: 'Sube de peso más lento que su meta tres semanas seguidas.',
      before: '2600 kcal',
      after: '2800 kcal',
      age: 'ayer',
    ),
  ];

  @override
  Future<ProHome> home() async => ProHome(
    firstName: firstName,
    ideas: const [
      Idea(
        clientId: 'sofia',
        initials: 'SR',
        text: 'Sofía Rojas no tiene plan',
        action: 'Armar rutina',
        request: 'Rutina para Sofía, 3 días, empieza de cero. Trabaja de pie todo el día y prefiere máquinas.',
      ),
      Idea(
        clientId: 'milagros',
        initials: 'MC',
        text: 'Milagros Chávez necesita dieta',
        action: 'Armar dieta',
        request: 'Dieta para Milagros. Desayuna rápido y almuerza de táper. Quiere bajar 4 kg para marzo.',
      ),
    ],
    proposals: [for (final p in proposals) if (!_done.contains(p.id)) p],
    requests: [
      for (final r in const [
        JoinRequest(id: 'r-andrea', name: 'Andrea Quispe', initials: 'AQ', summary: 'Bajar grasa · molestia de rodilla · Surco'),
      ])
        if (!_done.contains(r.id)) r,
    ],
    attention: const [
      Attention(clientId: 'carlos', name: 'Carlos Huamán', since: '9 d', reason: 'No entrena: te dejé un mensaje listo', urgent: true),
      Attention(clientId: 'ana', name: 'Ana Paredes', since: '3 d', reason: 'No registra comidas desde el lunes'),
      Attention(clientId: 'milagros', name: 'Milagros Chávez', since: 'mar', reason: 'Check-in sin revisar · bajó 0,6 kg'),
      Attention(clientId: 'piero', name: 'Piero Gutiérrez', since: 'sáb', reason: 'Su membresía vence el sábado'),
    ],
  );

  @override
  Future<List<ClientRow>> clients() async => const [
    ClientRow(id: 'lucia', name: 'Lucía Fernández', initials: 'LF', detail: 'Torso / Pierna 4 días · ajuste por aprobar', state: ClientState.proposal),
    ClientRow(id: 'carlos', name: 'Carlos Huamán', initials: 'CH', detail: 'Sin entrenar hace 9 días', state: ClientState.attention),
    ClientRow(id: 'ana', name: 'Ana Paredes', initials: 'AP', detail: 'Sin registrar comidas desde el lunes', state: ClientState.attention),
    ClientRow(id: 'milagros', name: 'Milagros Chávez', initials: 'MC', detail: 'Check-in del martes sin revisar', state: ClientState.attention),
    ClientRow(id: 'piero', name: 'Piero Gutiérrez', initials: 'PG', detail: 'Membresía vence el sábado', state: ClientState.attention),
    ClientRow(id: 'sofia', name: 'Sofía Rojas', initials: 'SR', detail: 'Entró el lunes · sin rutina', state: ClientState.noPlan),
    ClientRow(id: 'jorge', name: 'Jorge Vásquez', initials: 'JV', detail: '5 de 5 sesiones esta semana', state: ClientState.onTrack),
    ClientRow(id: 'renzo', name: 'Renzo Castillo', initials: 'RC', detail: 'Ajuste de dieta por aprobar', state: ClientState.proposal),
    ClientRow(id: 'daniela', name: 'Daniela Soto', initials: 'DS', detail: '4 de 4 sesiones · registró todo', state: ClientState.onTrack),
  ];

  @override
  Future<List<Conversation>> conversations() async => const [
    Conversation(clientId: 'lucia', name: 'Lucía Fernández', initials: 'LF', last: '¿Puedo hacer cardio si me duele la rodilla?', when: '10:05', unread: 2),
    Conversation(clientId: 'milagros', name: 'Milagros Chávez', initials: 'MC', last: 'Te mandé mi check-in', when: 'mar', unread: 1),
    Conversation(clientId: 'jorge', name: 'Jorge Vásquez', initials: 'JV', last: 'Tú: Buenísimo, sube 2,5 kg el lunes', when: 'lun'),
    Conversation(clientId: 'carlos', name: 'Carlos Huamán', initials: 'CH', last: 'Tú: ¿Todo bien? Te extrañamos', when: 'dom'),
  ];

  @override
  Future<List<ChatLine>> chat(String clientId) async => switch (clientId) {
    'lucia' => const [
      ChatLine(mine: false, text: 'Me duele la rodilla derecha al bajar en la sentadilla, desde la semana pasada.', time: 'mar 18:40'),
      ChatLine(mine: true, text: 'Gracias por avisar. Esta semana no la fuerces, baja solo hasta donde no duela.', time: 'mar 19:02'),
      ChatLine(mine: false, text: '¿Puedo hacer cardio si me duele la rodilla? Estaba pensando en salir a correr el sábado.', time: '10:05'),
    ],
    _ => const [ChatLine(mine: false, text: 'Hola, ¿cómo voy?', time: 'lun')],
  };

  @override
  Future<List<LibraryItem>> library() async => const [
    LibraryItem(name: 'Prensa de piernas', detail: 'Cuádriceps · máquina · principiante'),
    LibraryItem(name: 'Sentadilla goblet con kettlebell', detail: 'Cuádriceps · kettlebell · principiante'),
    LibraryItem(name: 'Hip thrust en máquina', detail: 'Glúteos · máquina · principiante'),
    LibraryItem(name: 'Peso muerto rumano con mancuernas', detail: 'Isquiotibiales · mancuernas · intermedio'),
    LibraryItem(name: 'Curl femoral sentado', detail: 'Isquiotibiales · máquina · principiante'),
    LibraryItem(name: 'Zancada reversa con mancuernas', detail: 'Glúteos · mancuernas · intermedio'),
  ];

  @override
  Future<void> approve(String proposalId) async => _done.add(proposalId);

  @override
  Future<void> discard(String proposalId) async => _done.add(proposalId);

  @override
  Future<void> answerRequest(String requestId, {required bool accept}) async => _done.add(requestId);
}

class FakeAiRepository implements AiRepository {
  /// Entre palabra y palabra (cero en pruebas).
  FakeAiRepository({this.pace = const Duration(milliseconds: 28)});
  final Duration pace;

  Future<void> _wait(int steps) async {
    if (pace > Duration.zero) await Future<void>.delayed(pace * steps);
  }

  @override
  Future<ParsedRequest?> parse(String text) async {
    final t = text.toLowerCase();
    if (t.contains('milagros') || (t.contains('dieta') && !t.contains('sof'))) {
      return ParsedRequest(
        clientId: 'milagros',
        clientName: 'Milagros Chávez',
        kind: DraftKind.diet,
        text: text,
        context: 'Desayuno rápido · almuerzo de táper',
      );
    }
    if (t.contains('sof')) {
      return ParsedRequest(
        clientId: 'sofia',
        clientName: 'Sofía Rojas',
        kind: DraftKind.routine,
        text: text,
        days: '3 · lun, mié, vie',
        context: 'De pie todo el día · prefiere máquinas',
      );
    }
    return null;
  }

  @override
  Future<ContextNeeds> context(ParsedRequest request) async => request.kind == DraftKind.diet
      ? const ContextNeeds(
          facts: ['31 años', '72 kg · 1,60 m', 'Bajar grasa', 'Entrena 3 días', 'Oficina', 'Sin alergias', 'No le gusta el hígado', 'Cena tarde'],
          question: AiQuestion(text: 'Me falta una cosa: ¿cuántas comidas al día le acomodan?', options: ['3', '4', '5, con dos meriendas', 'Le pregunto']),
        )
      : const ContextNeeds(
          facts: ['34 años', '68 kg · 1,63 m', 'Principiante', 'Gym completo', '45 min', 'Ganar fuerza'],
          question: AiQuestion(text: 'Me falta una cosa: ¿tiene lesiones o molestias?', options: ['Ninguna', 'Rodilla', 'Espalda', 'Le pregunto']),
        );

  @override
  Stream<AiEvent> generate(ParsedRequest request, {String? answer}) async* {
    final diet = request.kind == DraftKind.diet;
    yield AiStatus(diet ? 'Eligiendo de las Tablas Peruanas · 1631 alimentos' : 'Armando el Día A · 61 de 194 ejercicios sirven');
    await _wait(8);
    final full = diet ? milagrosDiet : sofiaRoutine;
    yield AiDraft(
      DraftVersion(title: full.title, sections: [full.sections.first], totals: null, complete: false),
    );
    yield AiStatus(diet ? 'Sumando calorías y macros' : 'Armando el Día B y el Día C');
    await _wait(10);
    yield AiDraft(full);
  }

  @override
  Stream<AiEvent> revise(Draft draft, String instruction) async* {
    final t = instruction.toLowerCase();
    final v = draft.current;
    if (draft.kind == DraftKind.routine && t.contains('prensa') && v.row('a1')?.name != 'Prensa de piernas') {
      yield* typed(
        'Hecho en el Día A: **Prensa de piernas 3 × 10**. Sofía la aprende más rápido y descansa la espalda. '
        'El viernes tiene sentadilla hack, que es guiada en máquina: ¿la cambio también?',
        pace,
      );
      yield AiDraft(v.replace('a1', (r) => r.copyWith(name: 'Prensa de piernas', note: 'Cuádriceps · máquina')));
      return;
    }
    if (draft.kind == DraftKind.diet && (t.contains('lácte') || t.contains('lacte'))) {
      yield* typed(
        'Quité los 2 lácteos: **bebida de soya** en el desayuno y **palta** en la media tarde. '
        'Queda en **1529 kcal** y baja 5 g de proteína; sigue dentro de su meta.',
        pace,
      );
      yield AiDraft(milagrosSinLacteos);
      return;
    }
    yield* typed(
      'No encontré qué cambiar con eso. Nómbrame el ejercicio o el alimento, o toca su fila para cambiarlo tú.',
      pace,
    );
  }

  @override
  Stream<AiEvent> suggestReply(String clientId) => typed(
    'Mejor no corras por ahora: el impacto carga la rodilla. El sábado haz 30 min de bicicleta suave o elíptica, '
    'y si molesta, paras. El lunes vemos cómo sigue.',
    pace,
  );

  @override
  Future<List<String>> alternatives(Draft draft, DraftRow row) async {
    if (draft.kind == DraftKind.diet) {
      return switch (row.id) {
        'd2' => const ['Bebida de soya', 'Leche descremada'],
        'l2' => const ['Quinua cocida', 'Papa amarilla'],
        _ => const ['Mandarina', 'Granadilla'],
      };
    }
    final note = row.note ?? '';
    if (note.startsWith('Espalda')) return const ['Remo en máquina', 'Jalón al pecho'];
    if (note.startsWith('Cuádriceps')) return const ['Prensa de piernas', 'Sentadilla en máquina Smith'];
    if (note.startsWith('Pecho')) return const ['Press de pecho en máquina', 'Aperturas en máquina'];
    return const ['Plancha', 'Dead bug'];
  }

  @override
  Future<String> note(Draft draft) async {
    await _wait(4);
    return draft.kind == DraftKind.diet
        ? 'Milagros, aquí está tu dieta. El desayuno se arma en 3 minutos y el almuerzo aguanta en táper. '
              'Si algo no te gusta, me escribes y lo cambiamos.'
        : 'Sofía, empezamos con 3 días de cuerpo completo. Las dos primeras semanas son para aprender la técnica, '
              'sin apuro. Casi todo es sentada o apoyada, para que no te canses de pie. Cualquier molestia, escríbeme.';
  }

  @override
  Future<void> assign(Draft draft, {required DateTime start, required String note}) => _wait(6);
}

/// Dictado de prueba: escribe el pedido de Sofía como si se dijera en voz alta.
class FakeDictation implements Dictation {
  FakeDictation({this.pace = const Duration(milliseconds: 90)});
  final Duration pace;

  @override
  Stream<String> listen() async* {
    const said = 'rutina para sofía, 3 días, empieza de cero. trabaja de pie todo el día y prefiere máquinas';
    var text = '';
    for (final w in said.split(' ')) {
      if (pace > Duration.zero) await Future<void>.delayed(pace);
      text = text.isEmpty ? w : '$text $w';
      yield text;
    }
  }
}

const sofiaRoutine = DraftVersion(
  title: 'Cuerpo completo 3 días',
  why: 'Empieza de cero y se cansa de pie: 3 días de cuerpo completo con máquinas, sesiones de 45 min y casi todo sentada o apoyada.',
  sections: [
    DraftSection(title: 'Día A · lunes', trailing: '45 min', rows: [
      DraftRow(id: 'a1', name: 'Sentadilla goblet con kettlebell', amount: '3 × 10', note: 'Cuádriceps · kettlebell'),
      DraftRow(id: 'a2', name: 'Press de pecho en máquina', amount: '3 × 10', note: 'Pecho · máquina'),
      DraftRow(id: 'a3', name: 'Remo sentado en polea baja', amount: '3 × 12', note: 'Espalda · polea'),
      DraftRow(id: 'a4', name: 'Peso muerto rumano con mancuernas', amount: '3 × 10', note: 'Isquiotibiales · mancuernas'),
      DraftRow(id: 'a5', name: 'Plancha', amount: '3 × 30 s', note: 'Abdomen · peso corporal'),
    ]),
    DraftSection(title: 'Día B · miércoles', trailing: '45 min', rows: [
      DraftRow(id: 'b1', name: 'Hip thrust en máquina', amount: '3 × 12', note: 'Glúteos · máquina'),
      DraftRow(id: 'b2', name: 'Jalón al pecho', amount: '3 × 10', note: 'Espalda · polea'),
      DraftRow(id: 'b3', name: 'Press de hombros en máquina', amount: '3 × 10', note: 'Hombros · máquina'),
      DraftRow(id: 'b4', name: 'Curl femoral sentado', amount: '3 × 12', note: 'Isquiotibiales · máquina'),
      DraftRow(id: 'b5', name: 'Plancha lateral', amount: '3 × 20 s', note: 'Abdomen · peso corporal'),
    ]),
    DraftSection(title: 'Día C · viernes', trailing: '45 min', rows: [
      DraftRow(id: 'c1', name: 'Sentadilla hack', amount: '3 × 10', note: 'Cuádriceps · máquina'),
      DraftRow(id: 'c2', name: 'Press inclinado con mancuernas', amount: '3 × 10', note: 'Pecho · mancuernas'),
      DraftRow(id: 'c3', name: 'Remo en máquina', amount: '3 × 12', note: 'Espalda · máquina'),
      DraftRow(id: 'c4', name: 'Extensión de cuádriceps', amount: '3 × 12', note: 'Cuádriceps · máquina'),
      DraftRow(id: 'c5', name: 'Plancha', amount: '3 × 30 s', note: 'Abdomen · peso corporal'),
    ]),
  ],
);

/// Calculada de las Tablas Peruanas (INS/CENAN): 1565 kcal, 116 g de proteína, 186 g de carbohidratos y 40 g de grasa.
const milagrosDiet = DraftVersion(
  title: 'Déficit 1565 kcal',
  why: 'Unas 400 kcal menos que su gasto para bajar sin hambre: proteína en cada comida, un desayuno de 3 minutos y un almuerzo que aguanta en táper.',
  totals: DietTotals(kcal: 1565, protein: 116, carbs: 186, fat: 40),
  sections: [
    DraftSection(title: 'Desayuno · 7:30', trailing: '385 kcal', rows: [
      DraftRow(id: 'd1', name: 'Avena, hojuela cruda', amount: '1/2 taza', kcal: 150),
      DraftRow(id: 'd2', name: 'Yogurt de leche entera', amount: '1 vaso', kcal: 146),
      DraftRow(id: 'd3', name: 'Plátano de seda', amount: '1 unidad', kcal: 89),
    ]),
    DraftSection(title: 'Media mañana · 10:30', trailing: '130 kcal', rows: [
      DraftRow(id: 'm1', name: 'Manzana nacional', amount: '1 unidad', kcal: 75),
      DraftRow(id: 'm2', name: 'Almendra', amount: '1 cucharada', kcal: 55),
    ]),
    DraftSection(title: 'Almuerzo · 13:30', trailing: '555 kcal', rows: [
      DraftRow(id: 'l1', name: 'Pollo, pechuga sin piel, sancochada', amount: '1 porción', kcal: 225),
      DraftRow(id: 'l2', name: 'Arroz blanco corriente', amount: '1/4 taza crudo', kcal: 161),
      DraftRow(id: 'l3', name: 'Lentejas chicas cocidas', amount: '1/2 taza', kcal: 59),
      DraftRow(id: 'l4', name: 'Ensalada', amount: '1/2 plato', kcal: 110),
    ]),
    DraftSection(title: 'Media tarde · 17:00', trailing: '165 kcal', rows: [
      DraftRow(id: 't1', name: 'Queso fresco, reducido en grasa', amount: '1 tajada', kcal: 46),
      DraftRow(id: 't2', name: 'Pan integral', amount: '1 unidad', kcal: 119),
    ]),
    DraftSection(title: 'Cena · 20:00', trailing: '330 kcal', rows: [
      DraftRow(id: 'c1', name: 'Pescado bonito', amount: '1 filete mediano', kcal: 166),
      DraftRow(id: 'c2', name: 'Camote amarillo sin cáscara', amount: '1 mediano', kcal: 143),
      DraftRow(id: 'c3', name: 'Tomate y lechuga', amount: '1 unidad y 1 taza', kcal: 22),
    ]),
  ],
);

final milagrosSinLacteos = DraftVersion(
  title: 'Déficit 1529 kcal',
  why: milagrosDiet.why,
  totals: const DietTotals(kcal: 1529, protein: 111, carbs: 182, fat: 39),
  sections: [
    for (final s in milagrosDiet.sections)
      DraftSection(
        title: s.title,
        trailing: switch (s.title) {
          'Desayuno · 7:30' => '330 kcal',
          'Media tarde · 17:00' => '184 kcal',
          _ => s.trailing,
        },
        rows: [
          for (final r in s.rows)
            switch (r.id) {
              'd2' => r.copyWith(name: 'Bebida de soya', amount: '1 vaso', kcal: 91),
              't1' => r.copyWith(name: 'Palta', amount: '1/4 unidad', kcal: 65),
              _ => r,
            },
        ],
      ),
  ],
);
