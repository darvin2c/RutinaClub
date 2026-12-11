import 'package:clock/clock.dart';
import 'package:easygym/core/theme/app_theme.dart';
import 'package:easygym/models/org.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/state/mode.dart';
import 'package:easygym/ui/hilo/hilo.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';

Map<String, dynamic> _me() => fixture('me') as Map<String, dynamic>;

/// Karla: entrenadora en Gym Titan y, aparte, cliente en otro espacio.
FakeApi proApi() {
  final me = _me();
  final ms = (me['memberships'] as List).cast<Map<String, dynamic>>();
  final api = demoApi();
  api.on('GET', '/api/me', (_) => {
    'user': {'id': 'u-karla', 'name': 'Karla Mendoza', 'email': 'karla@demo.pe', 'phone': null, 'image': null},
    'memberships': [
      {...ms[0], 'role': 'trainer', 'clientStatus': null},
      ms[1],
    ],
  });
  return api;
}

Membership _m(String role, {String kind = 'gym'}) => Membership.fromJson({
  ...(_me()['memberships'] as List).first as Map<String, dynamic>,
  'role': role,
  'org': {...((_me()['memberships'] as List).first as Map)['org'] as Map<String, dynamic>, 'kind': kind},
});

/// Un componente suelto con el tema de Rutina Club.
Future<void> pumpPiece(WidgetTester tester, Widget child) async {
  await tester.binding.setSurfaceSize(const Size(400, 860));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    MaterialApp(
      theme: buildTheme(Brand.rutinaClub),
      home: MediaQuery(
        data: const MediaQueryData(size: Size(400, 860), disableAnimations: true),
        child: Scaffold(body: SingleChildScrollView(padding: const EdgeInsets.all(16), child: child)),
      ),
    ),
  );
  await tester.pump();
}

Draft _sofia() => const Draft(kind: DraftKind.routine, clientName: 'Sofía Rojas', versions: [sofiaRoutine]);

void main() {
  setUpAll(initFormats);

  group('Modo por rol', () {
    test('equipo = profesional; cliente = cliente; espacio personal = directo; sin espacio = ninguno', () {
      for (final r in ['owner', 'admin', 'trainer', 'nutritionist']) {
        expect(modeOf(_m(r)), AppMode.professional, reason: r);
      }
      expect(modeOf(_m('client')), AppMode.client);
      expect(modeOf(_m('client', kind: 'personal')), AppMode.direct);
      expect(modeOf(null), AppMode.none);
      expect(modeOf(null, direct: true), AppMode.direct);
    });

    test('cada modo es dueño de sus rutas; lo común vale en todos', () {
      expect(AppMode.professional.owns('/pro/hilo'), isTrue);
      expect(AppMode.professional.owns('/hoy'), isFalse);
      expect(AppMode.client.owns('/pro'), isFalse);
      expect(AppMode.client.owns('/mensajes'), isTrue);
      for (final m in AppMode.values) {
        expect(m.owns('/perfil'), isTrue);
        expect(m.owns('/avisos'), isTrue);
      }
      expect(AppMode.professional.home, '/pro');
    });

    test('el equipo ya no se descarta: memberships trae todas', () {
      final me = Me.fromJson({
        'user': _me()['user'],
        'memberships': [
          {...(_me()['memberships'] as List)[0] as Map<String, dynamic>, 'role': 'owner'},
          (_me()['memberships'] as List)[1],
        ],
      });
      expect(me.memberships, hasLength(2));
      expect(me.clientMemberships, hasLength(1));
    });
  });

  group('Borrador versionado', () {
    test('lo cambiado es la diferencia de las dos últimas versiones; deshacer quita la última', () {
      var d = _sofia();
      expect(d.changed, isEmpty);
      expect(d.canUndo, isFalse);
      d = d.push(d.current.replace('a1', (r) => r.copyWith(name: 'Prensa de piernas')));
      expect(d.changed.keys, ['a1']);
      expect(d.changed['a1']!.name, 'Sentadilla goblet con kettlebell');
      d = d.push(d.current.replace('b2', (r) => r.copyWith(amount: '4 × 10')));
      expect(d.changed.keys, ['b2'], reason: 'solo lo de la última versión');
      d = d.undo();
      expect(d.changed.keys, ['a1']);
      d = d.undo();
      expect(d.changed, isEmpty);
      expect(d.current.row('a1')!.name, 'Sentadilla goblet con kettlebell');
    });

    test('la IA responde de a palabras (streaming) y la versión llega al final', () async {
      final c = ThreadController(FakeAiRepository(pace: const Duration(milliseconds: 1)));
      await c.send('Rutina para Sofía, 3 días');
      await c.answer(c.items.whereType<AiItem>().first, 'Ninguna');
      final seen = <String>[];
      var streamingSeen = false;
      c.addListener(() {
        final last = c.items.last;
        if (last is AiItem && last.streaming) {
          streamingSeen = true;
          seen.add(last.text);
        }
      });
      await c.send('cambia la sentadilla por prensa');
      expect(streamingSeen, isTrue);
      expect(seen.length, greaterThan(5), reason: 'llega en trozos');
      expect(seen.first.length, lessThan(seen.last.length));
      final reply = c.items.last as AiItem;
      expect(reply.streaming, isFalse);
      expect(reply.text, startsWith('Hecho en el Día A'));
      expect(c.changedCount, 1);
      c.dispose();
    });
  });

  group('Componentes del hilo', () {
    testWidgets('burbujas: lo mío a la derecha y oscuro; la IA con su marca; el cliente con su avatar', (tester) async {
      await pumpPiece(
        tester,
        const Column(
          children: [
            MyBubble('Rutina para Sofía'),
            AiMessage(text: 'Voy a usar esto de su ficha:'),
            OtherBubble(name: 'Lucía Fernández', text: '¿Puedo hacer cardio?', time: '10:05'),
          ],
        ),
      );
      final mine = tester.getRect(find.text('Rutina para Sofía'));
      expect(mine.right, greaterThan(300), reason: 'a la derecha');
      expect(find.text('IA'), findsOneWidget);
      expect(find.text('LF'), findsOneWidget, reason: 'iniciales, sin caras inventadas');
    });

    testWidgets('texto en streaming lleva cursor; al terminar se va', (tester) async {
      await pumpPiece(tester, const StreamingText('Hecho en el Día A', streaming: true));
      expect(find.byKey(const Key('ai-caret')), findsOneWidget);
      await pumpPiece(tester, const StreamingText('Hecho en el Día A: **Prensa de piernas 3 × 10**.'));
      expect(find.byKey(const Key('ai-caret')), findsNothing);
      expect(find.textContaining('Prensa de piernas', findRichText: true), findsOneWidget);
    });

    testWidgets('ficha y pregunta: al responder queda marcada la elegida y no se puede cambiar', (tester) async {
      String? answered;
      await pumpPiece(
        tester,
        StatefulBuilder(
          builder: (context, set) => Column(
            children: [
              const FactChips(['34 años', 'Principiante']),
              QuestionCard(
                question: const AiQuestion(text: '¿Tiene lesiones?', options: ['Ninguna', 'Rodilla']),
                answer: answered,
                onAnswer: (v) => set(() => answered = v),
              ),
            ],
          ),
        ),
      );
      expect(find.text('34 años'), findsOneWidget);
      await tester.tap(find.byKey(const Key('answer-Rodilla')));
      await tester.pump();
      expect(answered, 'Rodilla');
      await tester.tap(find.byKey(const Key('answer-Ninguna')));
      await tester.pump();
      expect(answered, 'Rodilla', reason: 'respondida no cambia');
    });

    testWidgets('borrador: "aún no lo ve", fila cambiada con lo de antes tachado', (tester) async {
      final d = _sofia().push(sofiaRoutine.replace('a1', (r) => r.copyWith(name: 'Prensa de piernas')));
      await pumpPiece(tester, DraftCard(draft: d));
      expect(find.text('Sofía aún no lo ve'), findsOneWidget);
      expect(find.byKey(const Key('changed-a1')), findsOneWidget);
      final struck = find.byKey(const Key('struck-a1'));
      expect(find.descendant(of: struck, matching: find.text('Sentadilla goblet con kettlebell')), findsOneWidget);
      final line = tester.getRect(find.descendant(of: struck, matching: find.byType(Container)));
      final text = tester.getRect(find.descendant(of: struck, matching: find.byType(Text)));
      expect(line.width, text.width, reason: 'la raya cruza todo lo de antes');
      expect(line.center.dy, closeTo(text.center.dy, 2));
      expect(find.byKey(const Key('changed-a2')), findsNothing);
    });

    testWidgets('dieta: anillo de kcal y macros; "la ve" en femenino', (tester) async {
      await pumpPiece(tester, const DraftCard(draft: Draft(kind: DraftKind.diet, clientName: 'Milagros Chávez', versions: [milagrosDiet])));
      expect(find.byKey(const Key('kcal-ring')), findsOneWidget);
      expect(find.text('1565'), findsOneWidget);
      expect(find.text('kcal al día'), findsOneWidget);
      expect(find.text('116 g'), findsOneWidget);
      expect(find.text('Milagros aún no la ve'), findsOneWidget);
    });

    testWidgets('editar tocando: la fila se abre, − y + cambian y al cerrar se aplica', (tester) async {
      DraftRow? edited;
      String? open = 'a3';
      await pumpPiece(
        tester,
        StatefulBuilder(
          builder: (context, set) => DraftCard(
            draft: _sofia(),
            editing: open,
            alternatives: const ['Remo en máquina'],
            onTapRow: (id) => set(() => open = id),
            onEdit: (_, r) => edited = r,
          ),
        ),
      );
      expect(find.byKey(const Key('editor-a3')), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Más Series'));
      await tester.tap(find.byKey(const Key('swap-Remo en máquina')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('editor-close')));
      await tester.pump();
      expect(edited!.amount, '4 × 12');
      expect(edited!.name, 'Remo en máquina');
      expect(find.byKey(const Key('editor-a3')), findsNothing);
    });

    testWidgets('barra de cambios: cuenta y deshace', (tester) async {
      var undone = false;
      await pumpPiece(tester, ChangeBar(count: 2, onUndo: () => undone = true));
      expect(find.text('2 filas cambiadas'), findsOneWidget);
      await tester.tap(find.byKey(const Key('undo')));
      expect(undone, isTrue);
    });

    testWidgets('deslizar para asignar: a medias vuelve; hasta el final confirma; con TalkBack se toca', (tester) async {
      var done = 0;
      await pumpPiece(tester, SwipeToConfirm(label: 'Desliza para asignar', onConfirm: () => done++));
      await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(80, 0));
      await tester.pump(const Duration(milliseconds: 400));
      expect(done, 0, reason: 'a medias no asigna');
      await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(400, 0));
      await tester.pump(const Duration(milliseconds: 400));
      expect(done, 1);

      await pumpPiece(tester, SwipeToConfirm(key: const Key('other'), label: 'Desliza para asignar', onConfirm: () => done++));
      final semantics = tester.ensureSemantics();
      final node = tester.getSemantics(find.byKey(const Key('swipe-track')));
      expect(node.label, 'Desliza para asignar');
      node.owner!.performAction(node.id, SemanticsAction.tap);
      await tester.pump();
      expect(done, 2);
      semantics.dispose();
    });
  });

  group('App del profesional', () {
    testWidgets('una entrenadora abre su Inicio; al pasar al espacio donde es cliente ve Hoy', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        await pumpApp(tester, proApi());
        expect(find.byKey(const Key('pro-home')), findsOneWidget);
        expect(find.textContaining('¿Qué armamos hoy,'), findsOneWidget);
        expect(find.textContaining('Karla?'), findsOneWidget);
        expect(find.text('Inicio'), findsOneWidget);
        expect(find.text('Biblioteca'), findsOneWidget);
        expect(find.text('Hoy'), findsNothing, reason: 'no son las pestañas del cliente');
        expect(find.byKey(const Key('deck')), findsOneWidget);
        expect(find.text('1 DE 3'), findsOneWidget);
        await tester.tap(find.byKey(const Key('org-chip')));
        await settle(tester);
        await tester.tap(find.text('Coach Karla').last);
        await settle(tester, 30);
        expect(find.byKey(const Key('pro-home')), findsNothing);
        expect(find.text('Hoy'), findsWidgets);
      });
    });

    testWidgets('aprobar del mazo: sale la de arriba y queda la siguiente', (tester) async {
      await pumpApp(tester, proApi());
      await scrollTo(tester, find.byKey(const Key('deck-approve')), const Key('pro-home'));
      await tester.tap(find.byKey(const Key('deck-approve')));
      await settle(tester);
      expect(find.text('Aprobado: Lucía ya lo ve.'), findsOneWidget);
      expect(find.text('1 DE 2'), findsOneWidget);
      expect(find.text('Pedido de cambio · hace 12 min'.toUpperCase()), findsOneWidget);
      await settle(tester, 100); // el aviso se va solo
    });

    testWidgets('de la idea al cliente: ficha, pregunta, borrador, cambio conversando, deshacer, tocar fila y asignar', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        await pumpApp(tester, proApi());
        await tester.tap(find.byKey(const Key('idea-sofia')));
        await settle(tester);
        expect(find.text('Rutina para Sofía'), findsOneWidget);
        expect(find.text('34 años'), findsOneWidget);
        expect(find.text('Me falta una cosa: ¿tiene lesiones o molestias?'), findsOneWidget);
        expect(find.byKey(const Key('to-assign')), findsNothing, reason: 'sin borrador no hay qué asignar');

        await tester.tap(find.byKey(const Key('answer-Ninguna')));
        await settle(tester);
        expect(find.byKey(const Key('draft')), findsOneWidget);
        expect(find.text('Sofía aún no lo ve'), findsOneWidget);
        expect(find.byKey(const Key('to-assign')), findsOneWidget);

        await tester.enterText(find.byKey(const Key('composer')), 'cambia la sentadilla por prensa');
        await tester.pump();
        await tester.tap(find.byKey(const Key('composer-action')));
        await settle(tester);
        expect(find.textContaining('Hecho en el Día A', findRichText: true), findsOneWidget);
        expect(find.byKey(const Key('changed-a1')), findsOneWidget);
        expect(find.text('1 fila cambiada'), findsOneWidget);
        expect(find.text('Versión 2 del borrador'), findsOneWidget);
        expect(find.byKey(const Key('row-b1')), findsNothing, reason: 'conversando, solo el día cambiado');
        await scrollTo(tester, find.byKey(const Key('draft-show-all')), const Key('thread'));
        await tester.tap(find.byKey(const Key('draft-show-all')));
        await settle(tester);
        expect(find.byKey(const Key('draft-show-all')), findsNothing);
        await scrollTo(tester, find.byKey(const Key('row-b1')), const Key('thread'));

        await tester.tap(find.byKey(const Key('undo')));
        await settle(tester);
        expect(find.byKey(const Key('changed-a1')), findsNothing);
        expect(find.byKey(const Key('change-bar')), findsNothing);

        await scrollTo(tester, find.byKey(const Key('row-a2')), const Key('thread'));
        await tester.tap(find.byKey(const Key('row-a2')));
        await settle(tester);
        expect(find.text('Editando en el sitio'), findsOneWidget);
        await tester.tap(find.bySemanticsLabel('Más Reps'));
        await tester.pump();
        await tester.tap(find.byKey(const Key('editor-close')));
        await settle(tester);
        expect(find.byKey(const Key('changed-a2')), findsOneWidget);

        await tester.tap(find.byKey(const Key('to-assign')));
        await settle(tester);
        expect(find.text('Asignar a Sofía'), findsOneWidget);
        expect(find.text('Lunes 14'), findsOneWidget, reason: 'el próximo lunes');
        expect(find.textContaining('Sofía, empezamos con 3 días'), findsOneWidget);
        await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(400, 0));
        await settle(tester);
        expect(find.byKey(const Key('assigned')), findsOneWidget);
        expect(find.text('Sofía ya lo ve.'), findsOneWidget);
        await tester.tap(find.byKey(const Key('assigned-home')));
        await settle(tester);
        expect(find.byKey(const Key('pro-home')), findsOneWidget);
      });
    });

    testWidgets('dieta: sin lácteos baja de 1565 a 1529 kcal y marca los dos alimentos', (tester) async {
      await pumpApp(tester, proApi());
      await tester.tap(find.byKey(const Key('idea-milagros')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('answer-4')));
      await settle(tester);
      expect(find.text('Déficit 1565 kcal'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('composer')), 'sin lácteos');
      await tester.pump();
      await tester.tap(find.byKey(const Key('composer-action')));
      await settle(tester);
      expect(find.text('Déficit 1529 kcal'), findsOneWidget);
      expect(find.text('2 filas cambiadas'), findsOneWidget);
    });

    testWidgets('pedido dictado: la voz llena el pedido y abre el hilo', (tester) async {
      await pumpApp(tester, proApi());
      await tester.tap(find.byKey(const Key('pro-request-action')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('dictation-use')));
      await settle(tester);
      expect(find.textContaining('Rutina para sofía, 3 días'), findsOneWidget);
      expect(find.text('34 años'), findsOneWidget);
    });

    testWidgets('mensajes: la respuesta sugerida no se envía sola', (tester) async {
      await pumpApp(tester, proApi());
      await tester.tap(find.text('Mensajes'));
      await settle(tester);
      await tester.tap(find.byKey(const Key('conversation-lucia')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('suggest')));
      await settle(tester);
      expect(find.text('Lucía aún no la ve'), findsOneWidget);
      final before = find.byType(MyBubble).evaluate().length;
      await tester.tap(find.byKey(const Key('suggestion-send')));
      await settle(tester);
      expect(find.byType(MyBubble).evaluate().length, before + 1);
      expect(find.byKey(const Key('suggestion')), findsNothing);
    });

    testWidgets('clientes por estado y biblioteca con buscador sin tildes', (tester) async {
      await pumpApp(tester, proApi());
      await tester.tap(find.text('Clientes'));
      await settle(tester);
      expect(find.text('9 activos'), findsOneWidget);
      expect(find.text('SIN PLAN'), findsOneWidget);
      await tester.tap(find.text('Biblioteca'));
      await settle(tester);
      await tester.enterText(find.byKey(const Key('library-search')), 'cuadriceps');
      await settle(tester, 4);
      expect(find.text('Prensa de piernas'), findsOneWidget);
      expect(find.text('Hip thrust en máquina'), findsNothing);
    });
  });

  group('Entrada por caminos', () {
    FakeApi newApi({required Map<String, dynamic>? org}) {
      final api = demoApi();
      var created = false;
      api
        ..on('POST', '/api/auth/sign-up/email', (_) => const FakeResponse(200, {'token': 't'}, {'set-auth-token': 't'}))
        ..on('POST', '/api/orgs', (r) {
          created = true;
          return FakeResponse(201, {...org!, 'name': r.json['name'], 'kind': r.json['kind']});
        })
        ..on('GET', '/api/me', (_) => {
          'user': {'id': 'u-k', 'name': 'Karla Mendoza', 'email': 'k@x.pe', 'phone': null, 'image': null},
          'memberships': [
            if (created) {'org': {...org!, 'name': 'Coach Karla', 'kind': 'trainer'}, 'role': 'owner', 'clientStatus': null},
          ],
        });
      return api;
    }

    Future<void> signUp(WidgetTester tester, String path) async {
      await tester.tap(find.byKey(const Key('go-start')));
      await settle(tester);
      expect(find.text('¿Cómo vas a usar Rutina Club?'), findsOneWidget);
      await tester.tap(find.byKey(Key(path)));
      await settle(tester);
      await tester.enterText(find.byKey(const Key('signup-name')), 'Karla Mendoza');
      await tester.enterText(find.byKey(const Key('signup-email')), 'k@x.pe');
      await tester.enterText(find.byKey(const Key('signup-password')), 'Pesas2026!x!');
      await tester.tap(find.byKey(const Key('signup-submit')));
      await settle(tester, 40);
    }

    testWidgets('soy entrenadora: crea su espacio y entra a su Inicio', (tester) async {
      final org = (_me()['memberships'] as List)[1]['org'] as Map<String, dynamic>;
      final api = newApi(org: org);
      await pumpApp(tester, api, signedIn: false);
      await signUp(tester, 'go-pro');
      expect(api.calls('POST', '/api/orgs').single.json, {'name': 'Coach Karla', 'kind': 'trainer'});
      expect(find.byKey(const Key('pro-home')), findsOneWidget);
    });

    testWidgets('tengo un gym: pide el nombre del gym', (tester) async {
      await pumpApp(tester, newApi(org: null), signedIn: false);
      await tester.tap(find.byKey(const Key('go-start')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('go-gym')));
      await settle(tester);
      expect(find.byKey(const Key('signup-space')), findsOneWidget);
      await tester.enterText(find.byKey(const Key('signup-name')), 'Karla Mendoza');
      await tester.enterText(find.byKey(const Key('signup-email')), 'k@x.pe');
      await tester.enterText(find.byKey(const Key('signup-password')), 'Pesas2026!x!');
      await tester.tap(find.byKey(const Key('signup-submit')));
      await settle(tester);
      expect(find.text('Escribe el nombre de tu gym.'), findsOneWidget);
      // Atrás vuelve a los caminos, no a la bienvenida.
      await tester.tap(find.byKey(const Key('entry-back')));
      await settle(tester);
      expect(find.byKey(const Key('go-pro')), findsOneWidget);
    });

    testWidgets('sin espacio no es un callejón: puede empezar por su cuenta', (tester) async {
      await pumpApp(tester, newApi(org: null));
      await scrollTo(tester, find.byKey(const Key('noorg-direct')), const Key('noorg-list'));
      await tester.tap(find.byKey(const Key('noorg-direct')));
      await settle(tester, 30);
      expect(find.byKey(const Key('direct-home')), findsOneWidget);
    });

    testWidgets('por mi cuenta: entra al modo directo', (tester) async {
      await pumpApp(tester, newApi(org: null), signedIn: false);
      await signUp(tester, 'go-signup');
      expect(find.byKey(const Key('direct-home')), findsOneWidget);
    });
  });
}
