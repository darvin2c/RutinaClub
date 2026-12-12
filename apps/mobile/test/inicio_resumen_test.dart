import 'dart:convert';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/pro/proposals.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/pro/client_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/phase4.dart';

/// El Inicio de la API grabada (`test/fixtures/ai/inbox.json`): resumen del día y check-ins por revisar.
class _Inbox extends FakeProRepository {
  @override
  Future<ProHome> home() async =>
      homeFromInbox(asJson(jsonDecode(File('test/fixtures/ai/inbox.json').readAsStringSync())));
}

Future<void> _open(WidgetTester tester, {Size? size, double scale = 1}) => pumpApp(
  tester,
  proApi(),
  size: size,
  textScale: scale,
  withServices: (b) => Services(
    api: b.api,
    secure: b.secure,
    local: b.local,
    push: b.push,
    pro: _Inbox(),
    ai: b.ai,
    dictation: b.dictation,
    insights: b.insights,
    catalog: b.catalog,
    billing: b.billing,
    coach: b.coach,
  ),
);

void main() {
  testWidgets('el resumen del día va bajo el pedido y cuenta personas, como «Necesitan atención»', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 11, 13, 50)), () async {
      await _open(tester);
      final summary = find.byKey(const Key('pro-day-summary'));
      expect(summary, findsOneWidget);
      expect(
        find.descendant(of: summary, matching: find.textContaining('4 clientes necesitan tu atención')),
        findsOneWidget,
      );
      expect(find.textContaining(RegExp('atención · 4', caseSensitive: false)), findsOneWidget);
      // Va entre el pedido y las ideas: el pedido queda donde estaba.
      final request = tester.getBottomLeft(find.byKey(const Key('pro-request'))).dy;
      final idea = tester.getTopLeft(find.text('Lucía envió su check-in')).dy;
      expect(tester.getTopLeft(summary).dy, inInclusiveRange(request, idea));
    });
  });

  testWidgets('«Revisar» un check-in abre la ficha del cliente, no el chat', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 11, 13, 50)), () async {
      await _open(tester);
      await tester.tap(find.text('Lucía envió su check-in'));
      await settle(tester);
      final sheet = tester.widget<ClientProgressScreen>(find.byType(ClientProgressScreen));
      expect(sheet.clientId, '01a26629-b5d2-70d0-bae1-d8512df2b49b');
      expect(sheet.name, 'Lucía Fernández');
      expect(find.byKey(const Key('pro-chat')), findsNothing);
    });
  });

  testWidgets('a 360 con letra al 130 % el resumen entra entero y el micrófono sigue a mano', (tester) async {
    await withClock(Clock.fixed(DateTime(2026, 12, 11, 13, 50)), () async {
      await _open(tester, size: const Size(360, 780), scale: 1.3);
      expect(find.byKey(const Key('pro-request-action')).hitTestable(), findsOneWidget);
      final text = tester.widget<Text>(
        find.descendant(of: find.byKey(const Key('pro-day-summary')), matching: find.byType(Text)),
      );
      expect(text.maxLines, isNull, reason: 'no se corta');
      expect(tester.takeException(), isNull);
    });
  });
}
