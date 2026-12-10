import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:easygym/ui/fx/motion.dart';
import 'package:easygym/ui/fx/rolling_number.dart';

Widget _clock(String text, {bool descending = true}) => MaterialApp(
  home: Center(
    child: TickingNumber(text, descending: descending, style: const TextStyle(fontSize: 68)),
  ),
);

void main() {
  testWidgets('cifras con memoria: ruedan la primera vez y al cambiar; lo ya visto aparece quieto', (tester) async {
    Shown.forget();
    Widget n(String text) => MaterialApp(
      home: Center(child: RollingNumber(text, memory: 'kcal', style: const TextStyle(fontSize: 40))),
    );
    Shown.starts = 0;
    await tester.pumpWidget(n('863'));
    expect(Shown.starts, 3, reason: 'primera vez en la sesión: las tres cifras ruedan');
    await tester.pumpAndSettle();

    // Se va (otra pestaña) y vuelve con el mismo valor: quieto.
    await tester.pumpWidget(const SizedBox());
    Shown.starts = 0;
    await tester.pumpWidget(n('863'));
    await tester.pump(const Duration(milliseconds: 100));
    expect(Shown.starts, 0, reason: 'ya visto: no rueda de nuevo');
    expect(tester.hasRunningAnimations, isFalse);

    // Vuelve con otro valor: rueda solo lo que cambió, desde la cifra que se vio.
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(n('873'));
    expect(Shown.starts, 1, reason: 'solo el 6 → 7');
    await tester.pumpAndSettle();

    // Mientras está a la vista, un cambio también rueda.
    Shown.starts = 0;
    await tester.pumpWidget(n('874'));
    expect(Shown.starts, 1);
    await tester.pumpAndSettle();

    // Otra cuenta: se olvida y vuelve a rodar entera.
    await tester.pumpWidget(const SizedBox());
    Shown.forget();
    Shown.starts = 0;
    await tester.pumpWidget(n('874'));
    expect(Shown.starts, 3);
    await tester.pumpAndSettle();
  });

  testWidgets('el reloj del descanso mueve solo la cifra que cambia, un paso', (tester) async {
    await tester.pumpWidget(_clock('1:30'));
    await tester.pumpWidget(_clock('1:29'));
    await tester.pump(const Duration(milliseconds: 120));
    // A mitad del cambio: sale el 0, entra el 9 y el 3 pasa a 2; el minuto no se toca y no hay
    // cifras intermedias rodando (ni 8, ni 5…).
    for (final d in ['1', '3', '0', '2', '9']) {
      expect(find.text(d), findsOneWidget, reason: 'cifra $d');
    }
    for (final d in ['4', '5', '6', '7', '8']) {
      expect(find.text(d), findsNothing, reason: 'cifra $d');
    }
    await tester.pumpAndSettle();
    expect(find.text('3'), findsNothing);
    expect(find.text('0'), findsNothing);
    expect(find.bySemanticsLabel('1:29'), findsOneWidget);

    // Un segundo más: solo cambian las unidades.
    await tester.pumpWidget(_clock('1:28'));
    await tester.pump(const Duration(milliseconds: 120));
    expect(find.text('2'), findsOneWidget);
    expect(find.text('9'), findsOneWidget);
    expect(find.text('8'), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('9'), findsNothing);
  });
}
