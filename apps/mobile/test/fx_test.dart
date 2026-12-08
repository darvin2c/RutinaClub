import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:easygym/ui/fx/rolling_number.dart';

Widget _clock(String text, {bool descending = true}) => MaterialApp(
  home: Center(
    child: TickingNumber(text, descending: descending, style: const TextStyle(fontSize: 68)),
  ),
);

void main() {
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
