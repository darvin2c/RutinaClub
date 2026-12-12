import 'package:clock/clock.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/state/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/phase4.dart';

/// Hallazgo con la IA real: respondida una pregunta, la corrida que iba a generar preguntó lo que seguía (dónde
/// entrena) y la app no lo pintaba: lo tomaba por el mensaje del borrador. Se quedaba con «Rodilla» y nada más.
void main() {
  setUpAll(initFormats);

  testWidgets('una pregunta tras otra: la segunda se ve y, respondida, llega el borrador', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
      await pumpApp(
        tester,
        proApi(),
        withServices: (b) => Services(
          api: b.api,
          secure: b.secure,
          local: b.local,
          push: b.push,
          pro: b.pro,
          ai: FakeAiRepository(pace: Duration.zero, askNext: true),
          dictation: b.dictation,
          insights: b.insights,
          catalog: b.catalog,
          billing: b.billing,
          coach: b.coach,
        ),
      );
      await tapIn(tester, find.byKey(const Key('idea-sofia')));
      await settle(tester);
      await tapIn(tester, find.byKey(const Key('answer-Rodilla')));
      await settle(tester);
      expect(find.text('Antes de armar la rutina, ¿dónde entrena y con qué equipo?'), findsOneWidget);
      expect(find.byKey(const Key('answer-Gym')), findsOneWidget);
      expect(find.text('Pensando'), findsNothing);
      expect(find.byKey(const Key('draft')), findsNothing);

      await tapIn(tester, find.byKey(const Key('answer-Gym')));
      await settle(tester);
      expect(find.byKey(const Key('draft')), findsOneWidget);
      // La pregunta respondida sigue en el hilo, con lo elegido.
      expect(find.text('Antes de armar la rutina, ¿dónde entrena y con qué equipo?', skipOffstage: false), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 5));
    });
  });
}
