import 'dart:convert';

import 'package:clock/clock.dart' show Clock, withClock;
import 'package:easygym/core/push.dart';
import 'package:easygym/models/notification.dart';
import 'package:easygym/ui/messages/messages_tab.dart';
import 'package:easygym/ui/progress/checkin_screen.dart';
import 'package:easygym/ui/workout/workout_tab.dart';
import 'package:easygym/ui/common.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';

const titan = '01a256da-ffcc-7f06-b7f8-23bf037ec8cc';
const karla = '01a256db-0569-7395-845b-2725dabe06dc';

Map<String, dynamic> notif(
  String id,
  String kind,
  String title, {
  String body = '',
  String org = titan,
  Duration ago = const Duration(minutes: 5),
  bool read = false,
  Map<String, dynamic>? person,
}) {
  final at = DateTime.now().subtract(ago);
  return {
    'id': id,
    'kind': kind,
    'title': title,
    'body': body,
    'data': {'clientId': 'u1'},
    'org': {'id': org, 'name': org == titan ? 'Gym Titan' : 'Coach Karla'},
    'createdAt': at.toUtc().toIso8601String(),
    'readAt': read ? at.toUtc().toIso8601String() : null,
    'person': person,
  };
}

/// Lucía con tres avisos: dos sin leer (uno de Coach Karla) y uno leído de ayer.
FakeApi inboxApi() {
  final items = [
    notif('n1', 'routine_changed', 'Tu rutina cambió', body: 'Karla ajustó Fuerza 4 días.', org: karla),
    notif('n2', 'message', 'Nuevo mensaje de Diego', body: '¿Cómo vas con la dieta?', ago: const Duration(hours: 1),
        person: {'id': 'u-diego', 'name': 'Diego Ramos', 'image': '/api/avatars/diego.webp'}),
    notif('n3', 'checkin_reviewed', 'Tu check-in fue revisado', ago: const Duration(days: 1, hours: 1), read: true),
  ];
  final api = demoApi();
  api.on('GET', '/api/notifications', (r) {
    final unread = r.query['unread'] == 'true';
    final list = unread ? items.where((n) => n['readAt'] == null).toList() : items;
    return {'items': list, 'unreadCount': items.where((n) => n['readAt'] == null).length, 'nextCursor': null};
  });
  api.on('POST', '/api/notifications/read', (r) {
    final ids = (r.json['ids'] as List?)?.cast<String>();
    for (final n in items) {
      if (ids == null || ids.contains(n['id'])) n['readAt'] = DateTime.now().toUtc().toIso8601String();
    }
    return {'unreadCount': items.where((n) => n['readAt'] == null).length};
  });
  return api;
}

Future<void> openInbox(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('bell-button')));
  await settle(tester, 30);
  expect(find.text('Avisos'), findsWidgets);
}

/// Los avisos de vidrio se quedan unos segundos.
Future<void> bannersGone(WidgetTester tester) => tester.pump(const Duration(seconds: 6));

void main() {
  setUpAll(initFormats);

  test('modelo: tipo → pantalla, preferencias ida y vuelta', () {
    expect(routeForNotification('message'), '/mensajes');
    expect(routeForNotification('workout_reminder'), '/entreno');
    expect(routeForNotification('diet_changed'), '/comer');
    expect(routeForNotification('checkin_reminder'), '/progreso/checkin');
    expect(routeForNotification('membership_expiring'), isNull);
    final n = AppNotification.fromJson(notif('x', 'message', 'Hola', org: karla));
    expect(n.unread, isTrue);
    expect(n.orgName, 'Coach Karla');
    final p = NotificationPrefs.fromJson({
      'push': true,
      'messages': false,
      'checkins': true,
      'plan': true,
      'membership': true,
      'workoutReminder': {'enabled': true, 'time': '07:30'},
      'mealReminder': {'enabled': false, 'time': '20:30'},
      'weeklyCheckin': {'enabled': true, 'weekday': 3, 'time': '09:00'},
    });
    expect(p.messages, isFalse);
    expect(p.workoutReminder.time, '07:30');
    expect(p.toJson()['weeklyCheckin'], {'enabled': true, 'time': '09:00', 'weekday': 3});
    expect(p.toJson()['mealReminder'], {'enabled': false, 'time': '20:30'}, reason: 'sin weekday: la API es estricta');
  });

  group('Avisos', () {
    testWidgets('bandeja: campana con los sin leer, por día, y tocar abre su pantalla en su organización', (tester) async {
      final api = inboxApi();
      await pumpApp(tester, api);
      expect(find.descendant(of: find.byKey(const Key('bell-badge')), matching: find.text('2')), findsOneWidget);

      await openInbox(tester);
      expect(find.text('2 sin leer'), findsOneWidget);
      expect(find.text('HOY'), findsOneWidget);
      expect(find.text('AYER'), findsOneWidget);
      expect(find.textContaining('Coach Karla'), findsWidgets, reason: 'con dos organizaciones dice de cuál es');
      // Con persona, su cara (foto o iniciales) con el tipo en una insignia; sin persona, el ícono.
      final diego = find.descendant(of: find.byKey(const Key('notification-n2')), matching: find.byType(PersonAvatar));
      expect(tester.widget<PersonAvatar>(diego).image, '/api/avatars/diego.webp');
      expect(find.descendant(of: find.byKey(const Key('notification-n2')), matching: find.byIcon(Icons.chat_bubble_rounded)), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('notification-n1')), matching: find.byType(PersonAvatar)), findsNothing);

      await tester.tap(find.byKey(const Key('notification-n1')));
      await settle(tester, 40);
      expect(api.calls('POST', '/api/notifications/read').single.json, {'ids': ['n1']});
      expect(find.byType(WorkoutTab), findsOneWidget, reason: 'rutina → Entreno');
      expect(api.requests.lastWhere((r) => r.path == '/api/me/plan').headers['X-Org-Id'], karla, reason: 'pasó a Coach Karla');
      expect(find.descendant(of: find.byKey(const Key('bell-badge')), matching: find.text('1')), findsOneWidget);
    });

    testWidgets('marcar todo como leído', (tester) async {
      final api = inboxApi();
      await pumpApp(tester, api);
      await openInbox(tester);
      await tester.tap(find.byKey(const Key('inbox-read-all')));
      await settle(tester, 20);
      expect(api.calls('POST', '/api/notifications/read').single.json, isEmpty);
      expect(find.text('Estás al día.'), findsOneWidget);
    });

    testWidgets('vacía: lo dice', (tester) async {
      await pumpApp(tester, demoApi());
      await openInbox(tester);
      expect(find.byKey(const Key('inbox-empty')), findsOneWidget);
      expect(find.text('Estás al día.'), findsOneWidget);
    });

    testWidgets('en vivo: llega uno, sube el número y su tarjeta lleva al hilo', (tester) async {
      final api = demoApi();
      var opened = 0;
      final live = jsonEncode(notif('n9', 'message', 'Nuevo mensaje de Diego', body: 'Mañana subimos peso.'));
      api.on('GET', '/api/notifications/stream', (_) {
        opened++;
        if (opened > 1) return const FakeRaw('event: ready\ndata: {}\nretry: 3000\n\n');
        return FakeRaw('event: ready\ndata: {}\nretry: 3000\n\nevent: notification\nid: n9\ndata: $live\n\n');
      });
      api.on('GET', '/api/threads/${((fixture('me') as Map)['user'] as Map)['id']}/stream', (_) => const FakeRaw('event: ready\ndata: {}\n\n'));
      var read = false;
      api.on('GET', '/api/notifications', (_) => {
            'items': read ? [] : [jsonDecode(live)],
            'unreadCount': read ? 0 : 1,
            'nextCursor': null,
          });
      api.on('POST', '/api/notifications/read', (_) {
        read = true;
        return {'unreadCount': 0};
      });
      await pumpApp(tester, api);
      await settle(tester, 10);
      expect(find.byKey(const Key('notification-banner')), findsOneWidget);
      expect(find.text('Mañana subimos peso.'), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('bell-badge')), matching: find.text('1')), findsOneWidget);

      await tester.tap(find.byKey(const Key('notification-banner')));
      await settle(tester, 40);
      expect(find.byType(MessagesTab), findsOneWidget);
      expect(api.calls('POST', '/api/notifications/read').single.json, {'ids': ['n9']});
      await bannersGone(tester);
    });

    testWidgets('permiso en la bandeja: activar registra el token; salir lo borra', (tester) async {
      final api = demoApi()
        ..on('POST', '/api/devices', (_) => const FakeResponse(201, {'id': 'd1', 'platform': 'android', 'createdAt': ''}))
        ..on('DELETE', '/api/devices/fcm-token-1234567890', (_) => const FakeResponse(204));
      final push = FakePush();
      await pumpApp(tester, api, push: push);
      expect(api.calls('POST', '/api/devices'), isEmpty, reason: 'no se pide al abrir la app');
      expect(push.requests, 0);

      await openInbox(tester);
      expect(find.byKey(const Key('push-card')), findsOneWidget);
      await tester.tap(find.byKey(const Key('push-enable')));
      await settle(tester, 20);
      expect(push.requests, 1);
      expect(api.calls('POST', '/api/devices').single.json, {'token': 'fcm-token-1234567890', 'platform': 'android'});
      expect(find.byKey(const Key('push-card')), findsNothing);
      expect(find.text('Listo, te avisaremos'), findsOneWidget);
      await bannersGone(tester);

      // Salir: el teléfono deja de recibir avisos de esta cuenta.
      tester.state<NavigatorState>(find.byType(Navigator).first).pop();
      await settle(tester, 20);
      await tester.tap(find.byKey(const Key('profile-button')));
      await settle(tester, 30);
      await scrollTo(tester, find.byKey(const Key('sign-out')), const Key('profile-list'));
      await tester.tap(find.byKey(const Key('sign-out')));
      await settle(tester, 20);
      await tester.tap(find.text('Cerrar sesión').last);
      await settle(tester, 30);
      expect(api.calls('DELETE', '/api/devices/fcm-token-1234567890'), hasLength(1));
    });

    testWidgets('negado para siempre: la tarjeta lleva a los ajustes de Android', (tester) async {
      final push = FakePush(status: PushPermission.blocked);
      await pumpApp(tester, demoApi(), push: push);
      await openInbox(tester);
      expect(find.text('Abrir configuración de Android'), findsOneWidget);
      await tester.tap(find.byKey(const Key('push-enable')));
      await settle(tester);
      expect(push.settingsOpened, 1);
      expect(push.requests, 0);
    });

    testWidgets('tocado en el sistema con la app cerrada: abre el check-in en su organización', (tester) async {
      final api = demoApi()..on('POST', '/api/notifications/read', (_) => {'unreadCount': 0});
      final push = FakePush(
        status: PushPermission.granted,
        initial: {'kind': 'checkin_reminder', 'orgId': karla, 'notificationId': 'n7', 'clientId': 'u1'},
      )..answer = PushPermission.granted;
      api.on('POST', '/api/devices', (_) => const FakeResponse(201, {'id': 'd1', 'platform': 'android', 'createdAt': ''}));
      await pumpApp(tester, api, push: push);
      await settle(tester, 40);
      expect(find.byType(CheckinScreen), findsOneWidget);
      expect(api.calls('POST', '/api/notifications/read').single.json, {'ids': ['n7']});
      expect(api.calls('POST', '/api/devices'), hasLength(1), reason: 'con permiso dado, registra al entrar');
    });

    // A las 8:00 Comer abre con el desayuno destacado y con sus registros.
    testWidgets('tocado en el sistema con la app abierta: lleva a Comer', (tester) => withClock(Clock.fixed(DateTime(2026, 12, 8, 8)), () async {
      final api = demoApi()..on('POST', '/api/notifications/read', (_) => {'unreadCount': 0});
      final push = FakePush(status: PushPermission.granted);
      api.on('POST', '/api/devices', (_) => const FakeResponse(201, {}));
      await pumpApp(tester, api, push: push);
      push.openedTaps.add({'kind': 'meal_reminder', 'orgId': titan, 'notificationId': 'n8'});
      await settle(tester, 30);
      expect(find.text('Comer'), findsWidgets);
      expect(api.calls('POST', '/api/notifications/read').single.json, {'ids': ['n8']});
    }));

    testWidgets('ajustes: cada cambio se guarda; sin push los demás se apagan a la vista', (tester) async {
      final api = demoApi();
      var prefs = const NotificationPrefs().toJson();
      api.on('GET', '/api/me/notification-prefs', (_) => prefs);
      api.on('PUT', '/api/me/notification-prefs', (r) => prefs = r.json);
      await pumpApp(tester, api);
      await openInbox(tester);
      await tester.tap(find.byKey(const Key('inbox-settings')));
      await settle(tester, 30);
      expect(find.text('Ajustes de avisos'), findsOneWidget);

      await tester.tap(find.byKey(const Key('prefs-messages')));
      await settle(tester);
      expect(api.calls('PUT', '/api/me/notification-prefs').last.json['messages'], isFalse);

      await scrollTo(tester, find.byKey(const Key('prefs-weekday')), const Key('form-list'));
      await tester.tap(find.text('Mié'));
      await settle(tester);
      expect((api.calls('PUT', '/api/me/notification-prefs').last.json['weeklyCheckin'] as Map)['weekday'], 3);

      await scrollTo(tester, find.byKey(const Key('prefs-push')), const Key('form-list'));
      await tester.tap(find.byKey(const Key('prefs-push')));
      await settle(tester);
      expect(api.calls('PUT', '/api/me/notification-prefs').last.json['push'], isFalse);
      expect(find.text('Solo los verás aquí, en Avisos'), findsOneWidget);
    });

    testWidgets('ajustes: si no se guarda, vuelve como estaba y lo dice', (tester) async {
      final api = demoApi();
      api.on('GET', '/api/me/notification-prefs', (_) => const NotificationPrefs().toJson());
      api.on('PUT', '/api/me/notification-prefs', (_) => const FakeResponse(500, {'error': {'code': 'internal', 'message': 'Algo falló, intenta de nuevo.'}}));
      await pumpApp(tester, api);
      await openInbox(tester);
      await tapIn(tester, find.byKey(const Key('inbox-settings')));
      await settle(tester, 30);
      await tapIn(tester, find.byKey(const Key('prefs-plan')));
      await settle(tester);
      expect(find.text('Algo falló, intenta de nuevo.'), findsOneWidget);
      final sw = tester.widget<Switch>(find.descendant(of: find.byKey(const Key('prefs-plan')), matching: find.byType(Switch)));
      expect(sw.value, isTrue);
      await bannersGone(tester);
    });

    testWidgets('en contexto: tras mandar un mensaje ofrece los avisos, una sola vez', (tester) async {
      final api = demoApi();
      final userId = ((fixture('me') as Map)['user'] as Map)['id'] as String;
      var n = 0;
      api.on('GET', '/api/threads/$userId/stream', (_) => const FakeRaw('event: ready\ndata: {}\n\n'));
      api.on('POST', '/api/devices', (_) => const FakeResponse(201, {}));
      api.on('POST', '/api/threads/$userId/messages', (r) => {
            'id': 'm${++n}',
            'author': {'id': userId, 'name': 'Lucía Fernández', 'role': 'client'},
            'body': r.json['body'],
            'photoUrls': [],
            'readBy': [],
            'createdAt': DateTime.now().toUtc().toIso8601String(),
          });
      final push = FakePush();
      await pumpApp(tester, api, push: push);
      await tester.tap(find.text('Mensajes').last);
      await settle(tester, 30);
      expect(push.requests, 0, reason: 'abrir Mensajes no pregunta nada');

      await tester.enterText(find.byKey(const Key('message-input')), 'Listo el entreno');
      await tester.pump();
      await tester.tap(find.byKey(const Key('message-send')));
      await settle(tester, 20);
      expect(find.text('¿Te avisamos cuando te respondan?'), findsOneWidget);
      await tester.tap(find.text('Activar avisos'));
      await settle(tester, 20);
      expect(push.requests, 1);
      expect(api.calls('POST', '/api/devices'), hasLength(1));
      await bannersGone(tester);

      push.status = PushPermission.ask; // aunque Android dejara preguntar otra vez
      await tester.enterText(find.byKey(const Key('message-input')), 'Y mañana cardio');
      await tester.pump();
      await tester.tap(find.byKey(const Key('message-send')));
      await settle(tester, 20);
      expect(find.text('¿Te avisamos cuando te respondan?'), findsNothing, reason: 'una sola vez por motivo');
    });

    testWidgets('abrir el hilo da por vistos sus avisos de mensaje', (tester) async {
      final api = inboxApi();
      final userId = ((fixture('me') as Map)['user'] as Map)['id'] as String;
      api.on('GET', '/api/threads/$userId/stream', (_) => const FakeRaw('event: ready\ndata: {}\n\n'));
      await pumpApp(tester, api);
      await tester.tap(find.text('Mensajes').last);
      await settle(tester, 30);
      expect(api.calls('POST', '/api/notifications/read').map((r) => jsonEncode(r.json)), contains('{"ids":["n2"]}'),
          reason: 'el de Gym Titan; el de Coach Karla queda');
      expect(find.descendant(of: find.byKey(const Key('bell-badge')), matching: find.text('1')), findsOneWidget);
    });
  });
}
