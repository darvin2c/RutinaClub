import 'package:easygym/app.dart';
import 'package:easygym/state/session.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';
import 'support/phase4.dart';

/// Aceptar una invitación de equipo dentro de la app: `GET /api/me/invitations` avisa (sobre en la
/// barra, el selector de espacios y la pantalla sin espacio), la invitación se abre en su pantalla de
/// siempre y, al unirse, la app entra al espacio nuevo sin perder los otros.
Map<String, dynamic> _orgJson(String id, String name, String kind) => {
  ...(((fixture('me') as Map<String, dynamic>)['memberships'] as List)[0]['org'] as Map<String, dynamic>),
  'id': id,
  'name': name,
  'kind': kind,
};

Map<String, dynamic> _invitation(String id, String org, {String role = 'trainer', String by = 'Rosa Paredes'}) => {
  'id': id,
  'email': 'karla@demo.pe',
  'name': null,
  'role': role,
  'status': 'pending',
  'expiresAt': DateTime.now().add(const Duration(days: 5)).toUtc().toIso8601String(),
  'org': {'name': org, 'kind': 'gym', 'brand': _orgJson('x', org, 'gym')['brand']},
  'invitedBy': {'name': by, 'image': null},
};

/// Karla (dueña de Coach Karla) invitada como entrenadora a Gym Fuerza; [others], invitaciones extra.
/// [user] y [memberships] cambian a quién se invita (Andrea, o alguien sin espacio).
FakeApi _invited({
  FakeApi? base,
  List<Map<String, dynamic>> others = const [],
  Map<String, dynamic>? user,
  List<Map<String, dynamic>>? memberships,
}) {
  final api = base ?? proApi();
  var joined = false;
  final me = user ?? {'id': 'karla', 'name': 'Karla Mendoza', 'email': 'karla@demo.pe', 'phone': null, 'image': null};
  final own = memberships ??
      [
        {'org': _orgJson('org-karla', 'Coach Karla', 'trainer'), 'role': 'owner', 'clientStatus': null, 'disciplines': ['training']},
      ];
  api
    ..on('GET', '/api/me', (_) => {
      'user': me,
      'memberships': [
        ...own,
        if (joined) {'org': _orgJson('org-fuerza', 'Gym Fuerza', 'gym'), 'role': 'trainer', 'clientStatus': null},
      ],
      'clearance': {'status': 'ok'},
    })
    ..on('GET', '/api/me/invitations', (_) => [if (!joined) _invitation('inv-9', 'Gym Fuerza'), ...others])
    ..on('GET', '/api/public/invitations/inv-9', (_) => _invitation('inv-9', 'Gym Fuerza'))
    ..on('POST', '/api/invitations/inv-9/accept', (_) {
      joined = true;
      return {'org': _orgJson('org-fuerza', 'Gym Fuerza', 'gym'), 'role': 'trainer'};
    });
  return api;
}

void main() {
  setUpAll(initFormats);

  ProviderContainer container(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp)));

  group('Invitaciones de equipo', () {
    testWidgets('el sobre avisa, abre la invitación y al unirse entra a Gym Fuerza sin perder Coach Karla', (tester) async {
      final api = _invited();
      await pumpApp(tester, api);
      final sem = tester.ensureSemantics();
      expect(find.byKey(const Key('invitations-button')), findsOneWidget);
      expect(find.bySemanticsLabel('Tienes una invitación'), findsOneWidget);
      sem.dispose();

      await tester.tap(find.byKey(const Key('invitations-button')));
      await settle(tester, 30);
      expect(find.text('Gym Fuerza'), findsWidgets);
      expect(find.text('Te invita Rosa Paredes', findRichText: true), findsOneWidget);
      await tester.tap(find.byKey(const Key('invitation-accept')));
      await settle(tester);
      expect(api.calls('POST', '/api/invitations/inv-9/accept'), hasLength(1));
      expect(find.text('Entras a Gym Fuerza. Tus otros espacios siguen arriba, en el selector.'), findsOneWidget);
      await settle(tester, 60);

      final session = container(tester).read(sessionProvider);
      expect(session.activeOrgId, 'org-fuerza');
      expect(session.memberships.map((m) => m.org.name), ['Coach Karla', 'Gym Fuerza']);
      // Ya no está pendiente: el sobre se va.
      expect(find.byKey(const Key('invitations-button')), findsNothing);
      // Y se puede volver a Coach Karla desde el selector.
      await tester.tap(find.byKey(const Key('org-chip')));
      await settle(tester);
      expect(find.text('Coach Karla'), findsWidgets);
    });

    testWidgets('en el selector de espacios las invitaciones van primero y se abren desde ahí', (tester) async {
      await pumpApp(tester, _invited());
      await tester.tap(find.byKey(const Key('org-chip')));
      await settle(tester);
      expect(find.byKey(const Key('pending-invitation-inv-9')), findsOneWidget);
      expect(find.text('Rosa Paredes te invitó como entrenador'), findsOneWidget);
      await tester.tap(find.byKey(const Key('pending-invitation-inv-9')));
      await settle(tester, 30);
      expect(find.byKey(const Key('invitation-accept')), findsOneWidget);
    });

    testWidgets('con dos invitaciones, el sobre abre la lista con las dos', (tester) async {
      await pumpApp(tester, _invited(others: [_invitation('inv-7', 'Nutri Vida', role: 'nutritionist', by: 'Luis Rojas')]));
      expect(find.text('2'), findsWidgets);
      await tester.tap(find.byKey(const Key('invitations-button')));
      await settle(tester);
      expect(find.byKey(const Key('invitations-sheet')), findsOneWidget);
      expect(find.text('Luis Rojas te invitó como nutricionista'), findsOneWidget);
      expect(find.byKey(const Key('pending-invitation-inv-9')), findsOneWidget);
    });

    testWidgets('por su cuenta (sin selector de espacios) también ve el sobre', (tester) async {
      final api = _invited(
        base: directApi(),
        user: {'id': 'andrea', 'name': 'Andrea Quispe', 'email': 'andrea@demo.pe', 'phone': null, 'image': null},
        memberships: [
          {'org': _orgJson('o-personal', 'Andrea Quispe', 'personal'), 'role': 'client', 'clientStatus': 'active'},
        ],
      );
      await pumpApp(tester, api, withServices: demo4);
      expect(find.byKey(const Key('app-logo')), findsOneWidget);
      expect(find.byKey(const Key('invitations-button')), findsOneWidget);
    });

    testWidgets('sin espacio todavía: la invitación está en la pantalla de espera, sin buscar el enlace', (tester) async {
      final api = _invited(
        user: {'id': 'ana', 'name': 'Ana Torres', 'email': 'karla@demo.pe', 'phone': null, 'image': null},
        memberships: const [],
      );
      await pumpApp(tester, api);
      expect(find.text('Te están esperando'), findsOneWidget);
      await tester.tap(find.byKey(const Key('pending-invitation-inv-9')));
      await settle(tester, 30);
      await tester.tap(find.byKey(const Key('invitation-accept')));
      await settle(tester, 60);
      expect(container(tester).read(sessionProvider).activeOrgId, 'org-fuerza');
    });

    testWidgets('si la lista no carga, no hay sobre ni error', (tester) async {
      final api = proApi()..on('GET', '/api/me/invitations', (_) => const FakeResponse(500, {'error': {'code': 'x', 'message': 'x'}}));
      await pumpApp(tester, api);
      expect(find.byKey(const Key('invitations-button')), findsNothing);
      expect(find.textContaining('Algo salió mal'), findsNothing);
    });
  });

  for (final (name, size, scale) in [
    ('360 dp, letra al 130 %', const Size(360, 740), 1.3),
    ('412 dp', const Size(412, 915), 1.0),
  ]) {
    testWidgets('invitaciones sin desbordes y tocables para TalkBack ($name)', (tester) async {
      final sem = tester.ensureSemantics();
      await pumpApp(
        tester,
        _invited(
          user: {'id': 'ana', 'name': 'Ana Torres', 'email': 'karla@demo.pe', 'phone': null, 'image': null},
          memberships: const [],
          others: [_invitation('inv-7', 'Centro de Nutrición Vida Sana', role: 'nutritionist', by: 'Luis Alberto Rojas')],
        ),
        size: size,
        textScale: scale,
      );
      expect(find.text('Te invitaron a 2 espacios'), findsOneWidget);
      expectButtonsActionable(tester, 'sin espacio');
      sem.dispose();
    });
  }
}
