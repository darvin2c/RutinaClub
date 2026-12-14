import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/ui/pro/pending_invites.dart' show expiresText;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Las invitaciones de clientes que nadie aceptó todavía, en Clientes: verlas, reenviarlas (WhatsApp, enlace nuevo
/// o correo) y cancelarlas. La forma de cada respuesta es la de `GET/POST/DELETE /api/invitations` (team.ts).
final _now = DateTime(2026, 12, 12, 10, 24);

Map<String, dynamic> _inv(String id, {String channel = 'link', String? name, String? phone, String? email, String role = 'client', int days = 5}) => {
  'id': id,
  'email': email,
  'channel': channel,
  'name': name,
  'phone': phone,
  'role': role,
  'status': 'pending',
  'expiresAt': _now.add(Duration(days: days)).toUtc().toIso8601String(),
  'invitedBy': {'id': 'karla', 'name': 'Karla Mendoza'},
};

/// Andrea (por WhatsApp), Pedro (por correo) y un entrenador invitado al equipo, que no va en Clientes.
FakeApi _api() {
  final api = proApi();
  final list = [
    _inv('i-andrea', name: 'Andrea Salas', phone: '987 654 321'),
    _inv('i-pedro', channel: 'email', email: 'pedro@correo.pe', days: 1),
    _inv('i-coach', channel: 'email', email: 'coach@correo.pe', role: 'trainer'),
  ];
  api
    ..on('GET', '/api/invitations', (_) => list)
    ..on('DELETE', '/api/invitations/i-andrea', (_) {
      list.removeWhere((i) => i['id'] == 'i-andrea');
      return FakeResponse(204, null);
    })
    ..on('POST', '/api/invitations/i-andrea/resend', (_) => {
      'invitation': _inv('i-andrea', name: 'Andrea Salas', phone: '987 654 321', days: 7),
      'link': 'https://app.rutinaclub.com/i/NUEVO1',
      'whatsappText': 'Hola Andrea, soy Karla de Coach Karla. Te armé un espacio en Rutina Club: https://app.rutinaclub.com/i/NUEVO1',
    })
    ..on('POST', '/api/invitations/i-pedro/resend', (_) => {
      'invitation': _inv('i-pedro', channel: 'email', email: 'pedro@correo.pe', days: 7),
      'link': null,
    });
  return api;
}

void main() {
  setUpAll(initFormats);

  GoRouter router(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tester.ensureVisible(f);
    await settle(tester, 4);
    await tester.tap(f, warnIfMissed: false);
    await settle(tester);
  }

  Future<FakeApi> openClients(WidgetTester tester, {FakeApi? api}) async {
    final a = api ?? _api();
    await pumpApp(tester, a, size: const Size(412, 915));
    router(tester).go('/pro/clientes');
    await settle(tester, 30);
    return a;
  }

  void testInvites(String name, Future<void> Function(WidgetTester tester) body) => testWidgets(name, (tester) async {
    await withClock(Clock.fixed(_now), () async {
      await body(tester);
      await tester.pump(const Duration(seconds: 6));
    });
  });

  group('Invitaciones sin aceptar', () {
    testInvites('en Clientes, al final: solo las de clientes, cómo se mandaron y cuándo vencen', (tester) async {
      await openClients(tester);
      await reveal(tester, find.byKey(const Key('pending-invites')));
      expect(find.text('INVITACIONES SIN ACEPTAR'), findsOneWidget);
      expect(find.text('Andrea Salas'), findsOneWidget);
      expect(find.text('Por WhatsApp · Vence en 5 días'), findsOneWidget);
      expect(find.text('pedro@correo.pe'), findsOneWidget);
      expect(find.text('Por correo · Vence mañana'), findsOneWidget);
      expect(find.text('coach@correo.pe'), findsNothing, reason: 'las del equipo van en el panel');
    });

    testInvites('reenviar por WhatsApp pide un enlace nuevo y abre WhatsApp con su número', (tester) async {
      final api = await openClients(tester);
      final launched = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/url_launcher'), (call) async {
        launched.add('${(call.arguments as Map)['url']}');
        return true;
      });
      await reveal(tester, find.byKey(const Key('pending-invite-i-andrea')));
      await tap(tester, find.byKey(const Key('pending-invite-i-andrea')));
      expect(find.byKey(const Key('pending-invite-sheet')), findsOneWidget);
      expect(find.textContaining('Todavía no entra con su enlace. Vence en 5 días. La invitó Karla Mendoza.'), findsOneWidget);
      await tap(tester, find.byKey(const Key('pending-invite-whatsapp')));
      expect(api.calls('POST', '/api/invitations/i-andrea/resend'), hasLength(1));
      // Por el plugin o por el respaldo (copiar), el mensaje lleva el enlace nuevo.
      if (launched.isNotEmpty) {
        expect(launched.single, startsWith('https://wa.me/51987654321?text='));
        expect(Uri.decodeComponent(launched.single), contains('/i/NUEVO1'));
      } else {
        expect(find.textContaining('copiamos el mensaje con el enlace nuevo'), findsOneWidget);
      }
    });

    testInvites('copiar un enlace nuevo: avisa que el anterior ya no sirve', (tester) async {
      final api = await openClients(tester);
      String? copied;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') copied = (call.arguments as Map)['text'] as String?;
        return null;
      });
      await reveal(tester, find.byKey(const Key('pending-invite-i-andrea')));
      await tap(tester, find.byKey(const Key('pending-invite-i-andrea')));
      await tap(tester, find.byKey(const Key('pending-invite-copy')));
      expect(api.calls('POST', '/api/invitations/i-andrea/resend'), hasLength(1));
      expect(copied, 'https://app.rutinaclub.com/i/NUEVO1');
      expect(find.text('Enlace nuevo copiado. El anterior ya no sirve.'), findsOneWidget);
    });

    testInvites('por correo: «Reenviar el correo»', (tester) async {
      final api = await openClients(tester);
      await reveal(tester, find.byKey(const Key('pending-invite-i-pedro')));
      await tap(tester, find.byKey(const Key('pending-invite-i-pedro')));
      expect(find.byKey(const Key('pending-invite-whatsapp')), findsNothing);
      await tap(tester, find.byKey(const Key('pending-invite-email')));
      expect(api.calls('POST', '/api/invitations/i-pedro/resend'), hasLength(1));
      expect(find.text('Le volvimos a mandar el correo a pedro@correo.pe.'), findsOneWidget);
    });

    testInvites('cancelar pregunta antes; al confirmar, sale de la lista', (tester) async {
      final api = await openClients(tester);
      await reveal(tester, find.byKey(const Key('pending-invite-i-andrea')));
      await tap(tester, find.byKey(const Key('pending-invite-i-andrea')));
      await tap(tester, find.byKey(const Key('pending-invite-cancel')));
      expect(find.text('¿Cancelar la invitación de Andrea?'), findsOneWidget);
      await tap(tester, find.text('Dejarla'));
      expect(api.calls('DELETE', '/api/invitations/i-andrea'), isEmpty);

      await tap(tester, find.byKey(const Key('pending-invite-i-andrea')));
      await tap(tester, find.byKey(const Key('pending-invite-cancel')));
      await tap(tester, find.text('Cancelar invitación'));
      expect(api.calls('DELETE', '/api/invitations/i-andrea'), hasLength(1));
      expect(find.text('Cancelaste la invitación de Andrea.'), findsOneWidget);
      await settle(tester, 30);
      expect(find.byKey(const Key('pending-invite-i-andrea')), findsNothing);
      expect(find.byKey(const Key('pending-invite-i-pedro')), findsOneWidget);
    });

    testInvites('sin ninguna pendiente, la sección no aparece', (tester) async {
      final api = proApi()..on('GET', '/api/invitations', (_) => []);
      await openClients(tester, api: api);
      expect(find.byKey(const Key('pending-invites')), findsNothing);
    });

    test('cuándo vence, en palabras', () {
      withClock(Clock.fixed(_now), () {
        expect(expiresText(_now.add(const Duration(hours: 3))), 'Vence hoy');
        expect(expiresText(_now.add(const Duration(days: 1))), 'Vence mañana');
        expect(expiresText(_now.add(const Duration(days: 7))), 'Vence en 7 días');
      });
    });
  });
}
