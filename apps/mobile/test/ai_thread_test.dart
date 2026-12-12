// El hilo con la IA contra lo que manda la API de verdad: respuestas y SSE grabados de la API
// local (fase 2, docs/API-IA.md §4) en test/fixtures/ai.

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/pro/ai_thread.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/pro/repository.dart';
import 'package:easygym/ui/pro/thread_screen.dart';

Json _json(String name) => asJson(jsonDecode(File('test/fixtures/ai/$name').readAsStringSync()));

/// Los eventos de un SSE grabado, ya convertidos.
Future<List<AiThreadEvent>> _sse(String name) async {
  final events = await parseSse(Stream.value(File('test/fixtures/ai/$name').readAsBytesSync())).toList();
  return [
    for (final e in events) ?aiEventFrom(e.event, asJson(jsonDecode(e.data))),
  ];
}

/// Un repositorio que reproduce lo grabado.
class _Recorded implements AiRepository {
  _Recorded(this.snapshot, this.events);
  AiSnapshot snapshot;
  final List<AiThreadEvent> events;
  int loads = 0;

  @override
  Future<AiSnapshot> load(String threadId) async {
    loads++;
    return snapshot;
  }

  @override
  Stream<AiThreadEvent> watch(String threadId) => Stream.fromIterable(events);

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError('${invocation.memberName}');
}

Future<void> _settle() async {
  for (var i = 0; i < 20; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('Conversión desde la API', () {
    test('hilo: título, cliente, borrador y "Modo demostración" solo con el proveedor simulado', () {
      final j = _json('thread.json');
      final t = AiThreadInfo.fromJson(j);
      expect(t.title, 'Rutina para Sofía');
      expect(t.clientName, 'Sofía Rojas');
      expect(t.kind, DraftKind.routine);
      expect(t.draftId, isNotNull);
      expect(t.demo, isFalse);
      expect(AiThreadInfo.fromJson({...j, 'provider': 'simulado'}).demo, isTrue);
    });

    test('la pregunta trae opciones con su valor (se manda el valor, no el texto)', () {
      final msgs = [for (final m in listOfJson(_json('thread.json')['messages'])) AiMsg.fromJson(m)];
      final q = msgs.last.part<QuestionPart>()!;
      expect(q.field, 'injuries');
      expect(q.canAskClient, isTrue);
      expect(q.chips.first.label, 'Ninguna');
      expect(q.chips.first.value, isEmpty);
      expect(q.chips[1].value, ['rodilla']);
      expect(msgs.last.part<FactsPart>()!.items, contains('29 años'));
    });

    test('versión editada tocando: prescripción, grupo y equipo legibles, y lo cambiado con su antes', () {
      final v = versionFromJson(_json('patch.json'));
      expect(v.number, 3);
      expect(v.sections, hasLength(3));
      expect(v.sections.first.title, startsWith('Día A · '), reason: 'el nombre largo se acorta');
      expect(v.sections.first.title, isNot(contains('Cuerpo completo A')));
      final row = v.row('r_ec8148cd7690')!;
      expect(row.amount, '4 × 8–10');
      expect(row.note, 'Pecho · máquina');
      expect(row.sets, 4);
      expect(row.restS, 60);
      expect(v.changes!.keys, ['r_ec8148cd7690']);
      expect(v.changes!['r_ec8148cd7690']!.amount, '3 × 10–15');
    });

    test('deshacer crea una versión nueva sin cambios marcados', () {
      final patched = versionFromJson(_json('patch.json'));
      final undone = versionFromJson(_json('undo.json'));
      expect(undone.number, 4);
      final d = Draft(kind: DraftKind.routine, clientName: 'Sofía Rojas', versions: [patched, undone]);
      expect(d.changed, isEmpty);
      expect(d.changedCount, 0);
      expect(undone.row('r_ec8148cd7690')!.amount, '3 × 10–15');
    });

    test('prescripción: rango, fija y por tiempo', () {
      expect(prescriptionText(sets: 3, repsMin: 10, repsMax: 15), '3 × 10–15');
      expect(prescriptionText(sets: 3, repsMin: 10, repsMax: 10), '3 × 10');
      expect(prescriptionText(sets: 3, durationS: 30), '3 × 30 s');
    });
  });

  group('El hilo con lo que llega en vivo', () {
    test('generar: pasos, filas provisionales y la versión; el "por qué" va en la tarjeta, no en una burbuja', () async {
      final generate = await _sse('stream-generate.txt');
      expect(generate.whereType<AiRowEvent>(), hasLength(18));
      final repo = _Recorded(
        AiSnapshot(
          thread: AiThreadInfo.fromJson(_json('thread.json')),
          messages: [for (final m in listOfJson(_json('thread.json')['messages'])) AiMsg.fromJson(m)],
        ),
        generate,
      );
      final c = ThreadController(repo);
      await c.openThread('t');
      await _settle();
      expect(c.version!.number, 1);
      expect(c.busy, isFalse);
      expect(c.items.whereType<DraftItem>(), hasLength(1));
      expect(c.items.whereType<StatusItem>(), isEmpty);
      final why = c.version!.why ?? '';
      expect(c.items.whereType<AiItem>().where((i) => why.isNotEmpty && i.text == why), isEmpty);
      // La respuesta "Ninguna" está en el hilo una sola vez.
      expect(c.items.whereType<MineItem>().where((i) => i.text == 'Ninguna'), hasLength(1));
      c.dispose();
    });

    test('reconectar repite eventos: nada se duplica', () async {
      final generate = await _sse('stream-generate.txt');
      final chat = await _sse('stream-chat.txt');
      final repo = _Recorded(
        AiSnapshot(thread: AiThreadInfo.fromJson(_json('thread.json'))),
        [...generate, ...chat, ...generate, ...chat],
      );
      final c = ThreadController(repo);
      await c.openThread('t');
      await _settle();
      expect(c.version!.number, 2, reason: 'la v1 repetida no vuelve atrás');
      expect(c.items.whereType<MineItem>().where((i) => i.text == 'cambia la sentadilla por prensa'), hasLength(1));
      expect(c.items.whereType<DraftItem>(), hasLength(1));
      expect(c.changedCount, 1);
      expect(c.draft!.changed.values.single.name, 'Sentadilla en Smith');
      expect(c.version!.row('r_eea4bd29db72')!.name, 'Prensa de piernas');
      c.dispose();
    });

    test('al conectar se lee el hilo: lo que pasó antes de escuchar no se pierde', () async {
      final repo = _Recorded(AiSnapshot(thread: AiThreadInfo.fromJson(_json('thread.json'))), const [AiReady(null)]);
      final c = ThreadController(repo);
      await c.openThread('t');
      await _settle();
      expect(repo.loads, 2, reason: 'al abrir y al recibir ready');
      c.dispose();
    });

    test('al asignar, la versión aprobada (días desde la fecha de inicio) reemplaza a la del borrador', () async {
      final info = AiThreadInfo.fromJson(_json('thread.json'));
      final draft = _json('patch.json');
      final repo = _Recorded(AiSnapshot(thread: info, version: versionFromJson(draft)), const []);
      final c = ThreadController(repo);
      await c.openThread('t');
      await _settle();
      expect(c.version!.sections.first.title, endsWith('· lunes'));
      // La API corrió los días al sábado sin cambiar el número de versión.
      final days = [
        for (final (i, d) in (draft['content']['days'] as List).indexed) {...asJson(d), 'weekday': [6, 1, 3][i % 3]},
      ];
      final approved = {...draft, 'content': {...asJson(draft['content']), 'days': days}};
      repo.snapshot = AiSnapshot(thread: info, version: versionFromJson(approved));
      c.markAssigned(const AiMsg(id: 'm-asignado', author: AiAuthor.system, body: 'Asignado'));
      await _settle();
      expect(c.version!.number, 3);
      expect(c.version!.sections.first.title, endsWith('· sábado'));
      c.dispose();
    });

    test('mientras corre: "Detener" a la vista y el estado del paso', () async {
      final generate = await _sse('stream-generate.txt');
      final running = generate.takeWhile((e) => e is! AiVersionEvent).toList();
      final repo = _Recorded(AiSnapshot(thread: AiThreadInfo.fromJson(_json('thread.json'))), running);
      final c = ThreadController(repo);
      await c.openThread('t');
      await _settle();
      expect(c.busy, isTrue);
      expect(c.draft!.current.complete, isFalse, reason: 'provisional');
      expect(c.draft!.current.rows.length, 18);
      final status = c.items.whereType<StatusItem>().single;
      expect(status.text, contains('Escribí por qué así'));
      c.dispose();
    });
  });

  group('Casos del hilo (repositorio de muestra)', () {
    Future<ThreadController> sofia(List<String> notices, {Duration pace = Duration.zero}) async {
      final c = ThreadController(FakeAiRepository(pace: pace), onNotice: notices.add);
      await c.send('Rutina para Sofía, 3 días');
      c.items.whereType<AiItem>().firstWhere((i) => i.question != null).onOption!('Ninguna');
      for (var i = 0; i < 2000 && (c.version == null || c.busy); i++) {
        await Future<void>.delayed(const Duration(milliseconds: 1));
      }
      return c;
    }

    test('el borrador cambió en otro lado: avisa y muestra la versión nueva', () async {
      final notices = <String>[];
      final repo = _Stale();
      final c = ThreadController(repo, onNotice: notices.add);
      await c.send('Rutina para Sofía, 3 días');
      c.items.whereType<AiItem>().firstWhere((i) => i.question != null).onOption!('Ninguna');
      for (var i = 0; i < 200 && (c.version == null || c.busy); i++) {
        await Future<void>.delayed(Duration.zero);
      }
      repo.stale = true;
      await c.edit('a2', const DraftEdit(sets: 4));
      expect(notices.last, contains('El borrador cambió'));
      expect(repo.loads, greaterThan(0), reason: 'vuelve a leer el hilo');
      c.dispose();
    });

    test('"Le pregunto": el hilo queda esperando al cliente y no deja escribir', () async {
      final notices = <String>[];
      final c = ThreadController(FakeAiRepository(pace: Duration.zero), onNotice: notices.add);
      await c.send('Rutina para Sofía, 3 días');
      c.items.whereType<AiItem>().firstWhere((i) => i.question != null).onOption!('Le pregunto a Sofía');
      for (var i = 0; i < 50; i++) {
        await Future<void>.delayed(Duration.zero);
      }
      expect(c.waitingClient, isTrue);
      expect(c.ready, isFalse);
      expect(notices.single, contains('Le preguntamos a Sofía'));
      expect(c.items.whereType<AiItem>().firstWhere((i) => i.question != null).answer, 'Le pregunto a Sofía');
      c.dispose();
    });

    test('sin para quién: lo pregunta; con un nombre que no conoce sigue preguntando', () async {
      final c = ThreadController(FakeAiRepository(pace: Duration.zero));
      await c.send('una rutina de 3 días');
      expect(c.thread, isNull);
      expect(c.items.last, isA<AiItem>());
      expect((c.items.last as AiItem).text, startsWith('¿Para quién es?'));
      c.dispose();
    });

    test('varios clientes con el mismo nombre: elige uno y recién abre el hilo', () async {
      final c = ThreadController(_TwoSofias());
      await c.send('Rutina para Sofía');
      final q = c.items.whereType<AiItem>().last;
      expect(q.question!.options, ['Sofía Rojas', 'Sofía Paredes']);
      expect(c.thread, isNull);
      q.onOption!('Sofía Paredes');
      for (var i = 0; i < 50 && c.thread == null; i++) {
        await Future<void>.delayed(Duration.zero);
      }
      expect(c.thread!.clientName, 'Sofía Paredes');
      c.dispose();
    });

    test('mientras la IA trabaja no se manda otra cosa', () async {
      final notices = <String>[];
      final c = await sofia(notices, pace: const Duration(milliseconds: 5));
      unawaited(c.send('cambia la sentadilla por prensa'));
      await Future<void>.delayed(const Duration(milliseconds: 2));
      expect(c.busy, isTrue);
      final before = c.items.whereType<MineItem>().length;
      await c.send('y otra cosa');
      expect(c.items.whereType<MineItem>().length, before, reason: 'ocupada: lo ignora');
      c.dispose();
    });
  });
}

/// Como el de muestra, pero el borrador cambia por otro lado.
class _Stale extends FakeAiRepository {
  _Stale() : super(pace: Duration.zero);
  bool stale = false;
  int loads = 0;

  @override
  Future<AiSnapshot> load(String threadId) {
    loads++;
    return super.load(threadId);
  }

  @override
  Future<DraftVersion> editRow(String draftId, int version, String rowId, DraftEdit edit) =>
      stale ? super.editRow(draftId, version - 1, rowId, edit) : super.editRow(draftId, version, rowId, edit);
}

/// Dos clientes que se llaman Sofía.
class _TwoSofias extends FakeAiRepository {
  _TwoSofias() : super(pace: Duration.zero);

  @override
  Future<ParsedRequest?> parse(String text) async => const ParsedRequest(
    clientId: 'sofia',
    clientName: 'Sofía Rojas',
    kind: DraftKind.routine,
    text: 'Rutina para Sofía',
    candidates: [ClientPick(id: 'sofia', name: 'Sofía Rojas', confidence: 0.5), ClientPick(id: 'sofia-p', name: 'Sofía Paredes', confidence: 0.5)],
  );
}
