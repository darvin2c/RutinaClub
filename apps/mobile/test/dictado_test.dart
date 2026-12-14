import 'dart:async';

import 'package:easygym/core/dictation.dart';
import 'package:easygym/pro/repository.dart';
import 'package:easygym/state/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/phase4.dart' show proApi;

/// Un dictado por guion: cada escucha hace lo que diga la siguiente entrada de [takes].
class _ScriptedDictation implements Dictation {
  _ScriptedDictation(this.takes);
  final List<Object> takes;
  var listens = 0;

  @override
  Stream<String> listen() async* {
    final take = takes[listens++];
    if (take is DictationProblem) throw DictationException(take);
    for (final t in take as List<String>) {
      yield t;
    }
  }
}

Services Function(Services) _with(Dictation d) => (b) => Services(
  api: b.api,
  secure: b.secure,
  local: b.local,
  push: b.push,
  pro: b.pro,
  ai: b.ai,
  dictation: d,
  insights: b.insights,
  catalog: b.catalog,
  billing: b.billing,
  coach: b.coach,
);

Future<void> _openDictation(WidgetTester tester, Dictation d) async {
  await pumpApp(tester, proApi(role: 'trainer'), withServices: _with(d));
  await tester.tap(find.byKey(const Key('pro-request-action')));
  await settle(tester);
}

void main() {
  group('dictado', () {
    testWidgets('sin permiso del micrófono: dice cómo darlo y deja volver a intentar', (tester) async {
      final d = _ScriptedDictation([
        DictationProblem.permission,
        ['rutina para sofía', 'rutina para sofía, 3 días'],
      ]);
      await _openDictation(tester, d);
      expect(find.text('Necesito el micrófono'), findsOneWidget);
      expect(find.textContaining('Configuración › Apps › Rutina Club › Permisos'), findsOneWidget);
      expect(find.byKey(const Key('dictation-use')), findsNothing);
      await tapIn(tester, find.byKey(const Key('dictation-retry')));
      await settle(tester);
      expect(d.listens, 2);
      await tapIn(tester, find.byKey(const Key('dictation-use')));
      await settle(tester);
      await reveal(tester, find.textContaining('Rutina para sofía, 3 días'));
      expect(find.textContaining('Rutina para sofía, 3 días'), findsOneWidget);
    });

    testWidgets('no te escuché: vuelve a intentar', (tester) async {
      final d = _ScriptedDictation([DictationProblem.noSpeech]);
      await _openDictation(tester, d);
      expect(find.text('No te escuché'), findsOneWidget);
      expect(find.byKey(const Key('dictation-retry')), findsOneWidget);
    });

    testWidgets('un teléfono sin dictado: invita a escribirlo y cierra la hoja', (tester) async {
      final d = _ScriptedDictation([DictationProblem.unavailable]);
      await _openDictation(tester, d);
      expect(find.text('Este teléfono no tiene dictado'), findsOneWidget);
      expect(find.byKey(const Key('dictation-retry')), findsNothing);
      await tester.tap(find.byKey(const Key('dictation-type')));
      await settle(tester);
      expect(find.byKey(const Key('dictation-status')), findsNothing);
    });

    test('los códigos de Android a lo que la hoja explica', () {
      expect(problemFor('error_permission'), DictationProblem.permission);
      expect(problemFor('error_insufficient_permissions'), DictationProblem.permission);
      expect(problemFor('error_no_match'), DictationProblem.noSpeech);
      expect(problemFor('error_speech_timeout'), DictationProblem.noSpeech);
      expect(problemFor('error_network'), DictationProblem.network);
      expect(problemFor('error_server_disconnected'), DictationProblem.network);
      expect(problemFor('error_language_unavailable'), DictationProblem.unavailable);
      expect(problemFor('error_client'), DictationProblem.other);
    });
  });
}
