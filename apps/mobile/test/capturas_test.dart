import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/library.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/direct/subscription_screen.dart' show mySubscriptionProvider;
import 'package:flutter/rendering.dart' show OffsetLayer;
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/ficha_api.dart';
import 'support/pausa.dart';
import 'support/harness.dart';
import 'support/phase4.dart';
import 'support/pro_api.dart';

/// Capturas del pulido (docs/app-ia/pulido/): la app con sus fuentes reales a 412 dp, a 360 dp con
/// la letra al 130 % y en oscuro. Solo corre con `--dart-define=CAPTURAS=true` y escribe en
/// `CAPTURAS_DIR` (por omisión `build/capturas`).
const _on = bool.fromEnvironment('CAPTURAS');
final _dir = Platform.environment['CAPTURAS_DIR'] ?? 'build/capturas';

Future<void> _snap(WidgetTester tester, String name) async {
  await settle(tester, 30);
  // De paso, los botones que TalkBack no puede tocar en esta pantalla.
  final dead = deadButtons(tester);
  if (dead.isNotEmpty) debugPrint('A11Y> $name: ${dead.join(' | ')}');
  await tester.runAsync(() async {
    final view = tester.binding.renderViews.first;
    final layer = view.debugLayer! as OffsetLayer;
    // La capa de la vista ya viene en píxeles físicos (lógicos × devicePixelRatio).
    final size = view.size * tester.view.devicePixelRatio;
    final image = await layer.toImage(Offset.zero & size);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    final f = File('$_dir/$name.png')..createSync(recursive: true);
    f.writeAsBytesSync(png!.buffer.asUint8List());
  });
}

/// En las capturas, un desborde no corta el recorrido: queda a la vista (la franja amarilla y
/// negra) y lo atrapan pulido_test y la suite con PULIDO=true.
void _keepGoingOnOverflow() {
  final original = FlutterError.onError;
  FlutterError.onError = (d) {
    if (d.exceptionAsString().contains('overflowed')) {
      debugPrint('OVERFLOW> ${d.exceptionAsString().split('\n').first}');
      return;
    }
    original?.call(d);
  };
  addTearDown(() => FlutterError.onError = original);
}

/// El cliente de la demo; con [dark], su espacio en tema oscuro.
FakeApi _demoApi({bool dark = false}) {
  final api = demoApi();
  if (!dark) return api;
  final me = api.routes['GET /api/me']!;
  api.on('GET', '/api/me', (r) async {
    final j = jsonDecode(jsonEncode(await me(r))) as Map<String, dynamic>;
    for (final m in j['memberships'] as List) {
      final org = m['org'] as Map<String, dynamic>;
      org['brand'] = {...?org['brand'] as Map<String, dynamic>?, 'appTheme': 'dark'};
    }
    return j;
  });
  return api;
}

/// El SSE del entrenador IA (`/api/me/coach/stream`), con un `retry` largo para no repetirlo.
FakeRaw _coachStream(List<(String, Map<String, Object?>)> events) => FakeRaw([
  'retry: 600000\nevent: ready\ndata: ${jsonEncode({'threadId': 'coach', 'activeRunId': null})}\n\n',
  for (final (event, data) in events) 'event: $event\ndata: ${jsonEncode(data)}\n\n',
].join());

Map<String, Object?> _coachMsg(String id, String body, List<Map<String, Object?>> parts) =>
    {'id': id, 'author': {'kind': 'ai'}, 'body': body, 'parts': parts, 'status': 'done', 'runId': 'r1'};

const _planSteps = [
  {'key': 'split', 'label': 'Rutina de 3 días en casa', 'detail': 'Unos 40 minutos por sesión', 'status': 'done'},
  {'key': 'validate', 'label': 'Revisé que cada ejercicio te sirva', 'detail': null, 'status': 'done'},
];

/// Andrea con su entrenador IA: [messages] ya conversados, [events] en vivo y su prueba.
FakeApi _coachApi({
  bool dark = false,
  String subscription = 'trial',
  List<Object> messages = const [],
  List<(String, Map<String, Object?>)> events = const [],
}) => directApi(dark: dark)
  ..on('GET', '/api/me/coach', (_) => {'adjustments': <Object>[], 'declined': <Object>[]})
  ..on('GET', '/api/me/coach/messages', (_) => messages)
  ..on('GET', '/api/me/coach/stream', (_) => _coachStream(events))
  ..on('GET', '/api/me/subscription', (_) => {'status': subscription, 'trialEndsAt': '2026-12-06T23:59:00-05:00'});

void main() {
  setUpAll(() async {
    await initFormats();
    if (_on) await loadAppFonts();
  });

  Future<void> go(WidgetTester tester, String path, {bool push = true, Object? extra}) async {
    final r = ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(routerProvider);
    push ? r.push(path, extra: extra) : r.go(path, extra: extra);
    await settle(tester);
  }

  Future<void> tap(WidgetTester tester, Finder f) async {
    await tester.ensureVisible(f);
    await settle(tester, 4);
    await tester.tap(f, warnIfMissed: false);
    await settle(tester);
  }

  for (final (tag, size, scale, dark) in [
    ('412', const Size(412, 915), 1.0, false),
    ('360-130', const Size(360, 740), 1.3, false),
    ('412-oscuro', const Size(412, 915), 1.0, true),
  ]) {
    // Por su cuenta y en la entrada manda el tema del teléfono (la marca de Rutina Club).
    void systemDark(WidgetTester tester) {
      if (!dark) return;
      tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    }

    testWidgets('entrada $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false; // sombras reales (flutter_test las pinta como bloques)
      systemDark(tester);
      // La portada en su cuadro final (el borrador aprobado), no a mitad de la animación.
      tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
      addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
      await pumpApp(tester, demoApi(), signedIn: false, size: size, textScale: scale);
      await _snap(tester, 'entrada-inicio-$tag');
      await tap(tester, find.byKey(const Key('go-start')));
      await _snap(tester, 'entrada-caminos-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('entrada formularios $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      systemDark(tester);
      final api = demoApi()..on('POST', '/api/auth/request-password-reset', (_) => {'status': true});
      await pumpApp(tester, api, signedIn: false, size: size, textScale: scale);
      Future<void> type(String key, String text) async {
        await tester.ensureVisible(find.byKey(Key(key)));
        await tester.enterText(find.byKey(Key(key)), text);
        await settle(tester, 4);
      }

      Future<void> unfocus() async {
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester, 10);
      }

      await tap(tester, find.byKey(const Key('go-login')));
      await unfocus();
      await _snap(tester, 'entrada-entrar-$tag');
      await tap(tester, find.byKey(const Key('login-submit')));
      await unfocus();
      await _snap(tester, 'entrada-entrar-errores-$tag');
      // Con el teclado arriba: el botón sigue a la vista.
      tester.view.viewInsets = FakeViewPadding(bottom: 300 * tester.view.devicePixelRatio);
      await settle(tester, 10);
      await _snap(tester, 'entrada-entrar-teclado-$tag');
      tester.view.resetViewInsets();
      await settle(tester, 10);
      await tap(tester, find.byKey(const Key('go-forgot')));
      await unfocus();
      await _snap(tester, 'entrada-olvide-$tag');
      await type('forgot-email', 'andrea@correo.pe');
      await tap(tester, find.byKey(const Key('forgot-submit')));
      await _snap(tester, 'entrada-enviado-$tag');
      await tap(tester, find.byKey(const Key('entry-back')));
      await tap(tester, find.byKey(const Key('entry-back')));
      await tap(tester, find.byKey(const Key('go-start')));
      await tap(tester, find.byKey(const Key('go-signup')));
      await unfocus();
      await _snap(tester, 'entrada-crear-$tag');
      await tap(tester, find.byKey(const Key('entry-back')));
      await tap(tester, find.byKey(const Key('go-pro')));
      await type('signup-name', 'Rosa Quispe');
      await type('signup-email', 'rosa@correo.pe');
      await type('signup-password', 'clave-segura-1');
      await unfocus();
      await _snap(tester, 'entrada-crear-pro-$tag');
      await tap(tester, find.byKey(const Key('signup-submit')));
      await unfocus();
      await _snap(tester, 'entrada-espacio-$tag');
      await tap(tester, find.byKey(const Key('entry-back')));
      await tap(tester, find.byKey(const Key('entry-back')));
      await tap(tester, find.byKey(const Key('go-gym')));
      await type('signup-name', 'Jorge Salas');
      await type('signup-email', 'jorge@correo.pe');
      await type('signup-password', 'clave-segura-1');
      await tap(tester, find.byKey(const Key('signup-submit')));
      await unfocus();
      await _snap(tester, 'entrada-gym-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('invitacion $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      systemDark(tester);
      final expires = DateTime.now().add(const Duration(days: 6));
      final api = demoApi()
        ..on('GET', '/api/me', (_) => {'user': {'id': 'u-ana', 'name': 'Ana Torres', 'email': 'ana@correo.pe', 'phone': null, 'image': null}, 'memberships': []})
        ..on('GET', '/api/public/invitations/inv-1', (_) => {
          'id': 'inv-1',
          'email': 'ana@correo.pe',
          'role': 'client',
          'status': 'pending',
          'expiresAt': DateTime(expires.year, expires.month, expires.day, 12).toUtc().toIso8601String(),
          'org': {'name': 'Coach Karla', 'kind': 'trainer', 'brand': {'color': '#db2777', 'appTheme': 'light'}},
          'invitedBy': {'name': 'Karla Mendoza', 'image': null},
        });
      await pumpApp(tester, api, signedIn: false, size: size, textScale: scale);
      await tap(tester, find.byKey(const Key('go-start')));
      await tap(tester, find.byKey(const Key('go-invitation')));
      FocusManager.instance.primaryFocus?.unfocus();
      await _snap(tester, 'invitacion-codigo-$tag');
      await go(tester, '/invitacion/inv-1', push: false);
      await _snap(tester, 'invitacion-tarjeta-$tag');
      await tap(tester, find.byKey(const Key('invitation-accept')));
      FocusManager.instance.primaryFocus?.unfocus();
      await _snap(tester, 'invitacion-unirse-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('equipo $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      systemDark(tester);
      Map<String, dynamic> invitation() => {
        'id': 'inv-9',
        'email': 'karla@demo.pe',
        'role': 'trainer',
        'status': 'pending',
        'expiresAt': DateTime.now().add(const Duration(days: 5)).toUtc().toIso8601String(),
        'org': {'name': 'Gym Fuerza', 'kind': 'gym', 'brand': {'color': '#2563eb', 'appTheme': dark ? 'dark' : 'light'}},
        'invitedBy': {'name': 'Rosa Paredes', 'image': null},
      };
      final api = proApi(dark: dark)
        ..on('GET', '/api/me/invitations', (_) => [invitation()])
        ..on('GET', '/api/public/invitations/inv-9', (_) => invitation());
      await pumpApp(tester, api, size: size, textScale: scale);
      await _snap(tester, 'equipo-inicio-$tag');
      await tap(tester, find.byKey(const Key('org-chip')));
      await _snap(tester, 'equipo-selector-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('equipo invitacion $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      systemDark(tester);
      final api = demoApi()
        ..on('GET', '/api/public/invitations/inv-9', (_) => {
          'id': 'inv-9',
          'email': 'rosa@correo.pe',
          'role': 'trainer',
          'status': 'pending',
          'expiresAt': DateTime.now().add(const Duration(days: 5)).toUtc().toIso8601String(),
          'org': {'name': 'Gym Fuerza', 'kind': 'gym', 'brand': {'color': '#2563eb', 'appTheme': dark ? 'dark' : 'light'}},
          'invitedBy': {'name': 'Rosa Paredes', 'image': null},
        });
      await pumpApp(tester, api, signedIn: false, size: size, textScale: scale);
      await go(tester, '/invitacion/inv-9', push: false);
      await _snap(tester, 'equipo-invitacion-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('equipo sin espacio $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      systemDark(tester);
      final api = demoApi()
        ..on('GET', '/api/me', (_) => {
          'user': {'id': 'ana', 'name': 'Ana Torres', 'email': 'ana@correo.pe', 'phone': null, 'image': null},
          'memberships': [],
        })
        ..on('GET', '/api/me/invitations', (_) => [
          {
            'id': 'inv-9',
            'email': 'ana@correo.pe',
            'role': 'client',
            'status': 'pending',
            'expiresAt': DateTime.now().add(const Duration(days: 5)).toUtc().toIso8601String(),
            'org': {'name': 'Gym Fuerza', 'kind': 'gym', 'brand': {'color': '#2563eb', 'appTheme': dark ? 'dark' : 'light'}},
            'invitedBy': {'name': 'Rosa Paredes', 'image': null},
          },
        ]);
      await pumpApp(tester, api, size: size, textScale: scale);
      await _snap(tester, 'equipo-sin-espacio-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('retomar $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      systemDark(tester);
      await pumpApp(tester, proApi(dark: dark), size: size, textScale: scale);
      // Inicio, desplazado hasta debajo del compositor (donde va «Para retomar»).
      await tester.drag(find.byKey(const Key('pro-home')), const Offset(0, -420));
      await _snap(tester, 'retomar-inicio-$tag');
      await go(tester, '/pro/hilos');
      await _snap(tester, 'retomar-lista-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('ficha $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      systemDark(tester);
      await pumpApp(tester, proApi(role: 'trainer', dark: dark), withServices: demo4, size: size, textScale: scale);
      await go(tester, '/pro/cliente/lucia?nombre=Lucía Fernández');
      await _snap(tester, 'ficha-arriba-$tag');
      await scrollTo(tester, find.byKey(const Key('checkin-ck2')), const Key('client-progress'));
      await tester.drag(find.byKey(const Key('client-progress')), const Offset(0, -120));
      await settle(tester);
      await _snap(tester, 'ficha-checkin-$tag');
      final review = find.byKey(const Key('checkin-review-open-ck2'));
      if (review.evaluate().isNotEmpty) {
        await scrollTo(tester, review, const Key('client-progress'));
        await tester.tap(review);
        await settle(tester);
      }
      await _snap(tester, 'ficha-revisar-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('ajuste $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(dark: dark), size: size, textScale: scale);
        await go(tester, '/pro/hilo', extra: 'Ajusta la rutina de Sofía: menos piernas');
        await _snap(tester, 'ajuste-rutina-$tag');
        await go(tester, '/pro/hilo', extra: 'Ajusta la dieta de Milagros');
        await _snap(tester, 'ajuste-sin-plan-$tag');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('plantilla $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(dark: dark), size: size, textScale: scale);
        await go(tester, '/pro/hilo?plantilla=tpl-fullbody', extra: 'Arma una rutina a partir de mi plantilla «Full body 3 días».');
        await _snap(tester, 'plantilla-pregunta-$tag');
        final pick = find.byKey(const Key('answer-Elegir cliente'));
        if (pick.evaluate().isNotEmpty) {
          await tester.tap(pick);
          await settle(tester);
        }
        await _snap(tester, 'plantilla-selector-$tag');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('sin cliente $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        // Un espacio sin plantillas: el vacío de la biblioteca ofrece crear una.
        await pumpApp(
          tester,
          proApi(dark: dark),
          size: size,
          textScale: scale,
          withServices: (b) => Services(
            api: b.api,
            secure: b.secure,
            local: b.local,
            push: b.push,
            pro: _EmptyShelf(),
            ai: b.ai,
            dictation: b.dictation,
            insights: b.insights,
            catalog: b.catalog,
            billing: b.billing,
            coach: b.coach,
          ),
        );
        await go(tester, '/pro/biblioteca?seccion=plantillas', push: false);
        await _snap(tester, 'sin-cliente-vacio-$tag');
        await go(tester, '/pro/hilo', extra: 'Rutina de 3 días para principiantes en gym');
        await _snap(tester, 'sin-cliente-pregunta-$tag');
        await tap(tester, find.byKey(const Key('answer-Sin cliente: guardar como plantilla')));
        await _snap(tester, 'sin-cliente-borrador-$tag');
        await tap(tester, find.byKey(const Key('to-assign')));
        await _snap(tester, 'sin-cliente-guardada-$tag');
        await tap(tester, find.byKey(const Key('answer-Ver en Biblioteca')));
        await _snap(tester, 'sin-cliente-biblioteca-$tag');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('inicio sin clientes $tag', skip: !_on || dark, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        // Un entrenador recién unido a su gym: las respuestas reales de la API, sin clientes.
        final api = realProApi()
          ..on('GET', '/api/ai/inbox', (_) => proFixture('inbox-nuevo'))
          ..on('GET', '/api/clients', (_) => proFixture('clients-nuevo'))
          ..on('GET', '/api/threads', (_) => proFixture('threads-nuevo'))
          ..on('GET', '/api/ai/threads', (_) => const []);
        await pumpApp(tester, api, size: size, textScale: scale, withServices: withRealPro);
        await settle(tester, 30);
        await _snap(tester, 'inicio-sin-clientes-$tag');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('plantilla de dieta $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(
          tester,
          proApi(dark: dark),
          size: size,
          textScale: scale,
          withServices: (b) => Services(
            api: b.api,
            secure: b.secure,
            local: b.local,
            push: b.push,
            pro: _EmptyShelf(),
            ai: b.ai,
            dictation: b.dictation,
            insights: b.insights,
            catalog: b.catalog,
            billing: b.billing,
            coach: b.coach,
          ),
        );
        await go(tester, '/pro/hilo?nueva=plantilla');
        await _snap(tester, 'plantilla-dieta-tipo-$tag');
        await go(tester, '/pro/hilo', extra: 'Plantilla de dieta para bajar, vegetariana');
        await _snap(tester, 'plantilla-dieta-kcal-$tag');
        await tap(tester, find.byKey(const Key('answer-1800 kcal')));
        await _snap(tester, 'plantilla-dieta-borrador-$tag');
        await tap(tester, find.byKey(const Key('to-assign')));
        await tap(tester, find.byKey(const Key('answer-Ver en Biblioteca')));
        await tap(tester, find.text('Plantilla · 1800 kcal'));
        await _snap(tester, 'plantilla-dieta-detalle-$tag');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('varios $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(dark: dark), size: size, textScale: scale);
        await go(tester, '/pro/hilo', extra: 'Rutina de fuerza para principiantes, 3 días');
        await _snap(tester, 'varios-pregunta-$tag');
        final many = find.byKey(const Key('answer-Varios clientes'));
        if (many.evaluate().isNotEmpty) {
          await tester.tap(many);
          await settle(tester);
          for (final id in ['lucia', 'carlos', 'ana']) {
            await tester.ensureVisible(find.byKey(Key('pick-$id')));
            await tester.pump();
            await tester.tap(find.byKey(Key('pick-$id')));
            await tester.pump();
          }
          // De vuelta arriba: la nota y los primeros elegidos.
          await tester.drag(find.byKey(const Key('pick-ana')), const Offset(0, 900));
          await settle(tester);
          await _snap(tester, 'varios-selector-$tag');
          await tester.tap(find.byKey(const Key('client-picker-done')));
          await settle(tester);
        } else {
          await _snap(tester, 'varios-selector-$tag');
        }
        await _snap(tester, 'varios-listo-$tag');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('comer corregir $tag', skip: !_on, (tester) => withClock(Clock.fixed(DateTime(2026, 12, 8, 8)), () async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      final api = _demoApi(dark: dark);
      api.on('GET', '/api/foods/01a256da-fec2-7ed5-99ed-da12b39acc87', (_) => {
            'id': '01a256da-fec2-7ed5-99ed-da12b39acc87',
            'name': 'Pan francés fortificado con hierro',
            'group': 'cereales',
            'isDish': false,
            'per100g': {'kcal': 277, 'proteinG': 8.4, 'carbsG': 60.5, 'fatG': 0.3},
            'portions': [{'label': '1 unidad', 'grams': 44}],
          });
      await pumpApp(tester, api, size: size, textScale: scale);
      await tap(tester, find.text('Comer').last);
      await tap(tester, find.byKey(const Key('food-entry-01a256db-00db-70e9-b657-c81cb9d374dd')));
      await _snap(tester, 'comer-corregir-$tag');
      await tap(tester, find.byTooltip('Más'));
      await _snap(tester, 'comer-corregir-mas-$tag');
      debugDisableShadows = true;
      sem.dispose();
    }));

    testWidgets('checkin corregir $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      final api = _demoApi(dark: dark);
      final id = ((fixture('checkins') as List).first as Map)['id'] as String;
      await pumpApp(tester, api, size: size, textScale: scale);
      await tap(tester, find.text('Progreso').last);
      await tester.scrollUntilVisible(find.byKey(Key('checkin-edit-$id')), 200,
          scrollable: find.descendant(of: find.byKey(const Key('progress-list')), matching: find.byType(Scrollable)).first);
      await _snap(tester, 'checkin-tarjeta-$tag');
      await tap(tester, find.byKey(Key('checkin-edit-$id')));
      await _snap(tester, 'checkin-corregir-$tag');
      await tester.scrollUntilVisible(find.byKey(const Key('checkin-delete')), 200,
          scrollable: find.descendant(of: find.byKey(const Key('checkin-list')), matching: find.byType(Scrollable)).first);
      await _snap(tester, 'checkin-corregir-abajo-$tag');
      await tap(tester, find.byKey(const Key('checkin-delete')));
      await _snap(tester, 'checkin-borrar-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('entreno corregir $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      final api = _demoApi(dark: dark);
      final w = Map<String, dynamic>.from((fixture('workouts') as List).first as Map);
      api.on('GET', '/api/workouts/${w['id']}', (_) => w);
      await pumpApp(tester, api, size: size, textScale: scale);
      await tap(tester, find.text('Entreno').last);
      await reveal(tester, find.byKey(Key('recent-workout-${w['id']}')));
      await _snap(tester, 'entreno-lista-$tag');
      await tap(tester, find.byKey(Key('recent-workout-${w['id']}')));
      await _snap(tester, 'entreno-corregir-$tag');
      await reveal(tester, find.byKey(const Key('workout-edit-delete')));
      await _snap(tester, 'entreno-corregir-abajo-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('directo editar $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false;
      Object? ed(String name) => jsonDecode(File('test/fixtures/api/pro/edicion/$name.json').readAsStringSync());
      final ids = (ed('ids')! as Map).cast<String, String>();
      final draft = ids['draftId']!, row0 = ids['row0']!;
      final warning = ((ed('warn-add')! as Map)['warnings'] as List).first as Map;
      final api = directApi(dark: dark)
        ..on('POST', '/api/me/plan/edit', (_) => {'threadId': 't-self', 'draftId': draft, 'version': (ed('thread')! as Map)['version']})
        ..on('DELETE', '/api/ai/drafts/$draft/rows/$row0', (_) => ed('remove'))
        ..on(
          'POST',
          '/api/me/plan/edit/t-self/apply',
          (_) => FakeResponse(409, {
            'error': {
              'code': 'conflict',
              'message': warning['message'],
              'details': {'reason': 'SAFETY_BLOCK', 'warnings': [warning]},
            },
          }),
        );
      systemDark(tester);
      await pumpApp(tester, api, withServices: demo4, size: size, textScale: scale);
      await tap(tester, find.text('Entreno').last);
      await _snap(tester, 'directo-entreno-editar-$tag');
      await tap(tester, find.byKey(const Key('edit-my-routine')));
      await settle(tester, 30);
      await _snap(tester, 'directo-editar-$tag');
      await reveal(tester, find.byKey(Key('row-$row0')));
      await tester.drag(find.byKey(Key('row-$row0')), const Offset(-600, 0));
      await settle(tester, 30);
      await _snap(tester, 'directo-editar-quitado-$tag');
      await tap(tester, find.byKey(const Key('plan-edit-save')));
      await settle(tester, 30);
      await _snap(tester, 'directo-editar-bloqueado-$tag');
      await tester.tap(find.byTooltip('Volver'));
      await settle(tester);
      await _snap(tester, 'directo-editar-salir-$tag');
      await tap(tester, find.text('Descartar').last);
      await tap(tester, find.text('Comer').last);
      await _snap(tester, 'directo-comer-editar-$tag');
      debugDisableShadows = true;
      sem.dispose();
      await tester.pump(const Duration(seconds: 7));
    });

    testWidgets('directo $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false; // sombras reales (flutter_test las pinta como bloques)
      systemDark(tester);
      await pumpApp(tester, directApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'directo-hoy-$tag');
      await go(tester, '/profesionales?joint=rodilla', push: false);
      await _snap(tester, 'directo-catalogo-$tag');
      await tap(tester, find.byKey(const Key('filter-rating')));
      await _snap(tester, 'directo-catalogo-puntuacion-$tag');
      await tap(tester, find.text('4,5 o más'));
      await tap(tester, find.byKey(const Key('filter-specialty')));
      await _snap(tester, 'directo-catalogo-especialidad-$tag');
      await tap(tester, find.text('Rodilla y espalda').last);
      await _snap(tester, 'directo-catalogo-filtrado-$tag');
      await go(tester, '/profesional/karla');
      await _snap(tester, 'directo-perfil-$tag');
      await tester.scrollUntilVisible(find.byKey(const Key('review-report-rv1')), 200,
          scrollable: find.byType(Scrollable).first);
      await _snap(tester, 'directo-perfil-resenas-$tag');
      await tap(tester, find.byKey(const Key('review-report-rv1')));
      await _snap(tester, 'directo-reportar-$tag');
      Navigator.of(tester.element(find.byKey(const Key('report-send')))).pop();
      await settle(tester);
      await tap(tester, find.byKey(const Key('profile-hire')));
      await _snap(tester, 'directo-contratar-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    for (final (state, api) in [
      (
        'armando',
        () => _coachApi(dark: dark, events: [
          ('run', {'runId': 'r1', 'status': 'running', 'purpose': 'generate'}),
          ('step', {'runId': 'r1', ..._planSteps.first}),
        ]),
      ),
      (
        'listo',
        () => _coachApi(dark: dark, messages: [
          _coachMsg('m1', 'Listo, Andrea: ya tienes Cuerpo completo 3 días y Plan para bajar · 1548 kcal en Mi plan.', [
            {
              'type': 'steps',
              'steps': [
                ..._planSteps,
                {'key': 'energy', 'label': 'Dieta de unas 1550 kcal', 'detail': '5 comidas al día', 'status': 'done'},
              ],
            },
            {'type': 'assigned', 'plan': {'kind': 'routine', 'id': 'p1', 'name': 'Cuerpo completo 3 días'}, 'startDate': '2026-12-12'},
            {'type': 'assigned', 'plan': {'kind': 'diet', 'id': 'p2', 'name': 'Plan para bajar · 1548 kcal'}, 'startDate': '2026-12-12'},
          ]),
        ]),
      ),
      (
        'a-medias',
        () => _coachApi(dark: dark, messages: [
          _coachMsg('m1', 'Listo, Andrea: ya tienes Cuerpo completo 3 días en Mi plan. No pude armar tu dieta ahora; reinténtalo en un momento.', [
            {
              'type': 'steps',
              'steps': [
                ..._planSteps,
                {'key': 'energy', 'label': 'Dieta', 'detail': 'No se pudo armar ahora', 'status': 'skipped'},
              ],
            },
            {'type': 'assigned', 'plan': {'kind': 'routine', 'id': 'p1', 'name': 'Cuerpo completo 3 días'}, 'startDate': '2026-12-12'},
            {
              'type': 'actions',
              'items': [
                {'label': 'Reintentar la dieta', 'action': 'retry_plan'},
              ],
            },
          ]),
        ]),
      ),
      (
        'en-pausa',
        () => _coachApi(dark: dark, subscription: 'lapsed', messages: [
          {'id': 'u1', 'author': {'kind': 'person'}, 'body': 'Hoy solo tengo 20 minutos', 'parts': <Object>[], 'status': 'done'},
          _coachMsg('m1', 'Te dejé listo en Hoy, solo por esta vez, un circuito con lo más importante de tu Día A.', []),
        ]),
      ),
    ]) {
      testWidgets('entrenador $state $tag', skip: !_on, (tester) async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false; // sombras reales (flutter_test las pinta como bloques)
        systemDark(tester);
        await pumpApp(tester, api(), size: size, textScale: scale);
        await tap(tester, find.byKey(const Key('tab-/entrenador')));
        await _snap(tester, 'entrenador-$state-$tag');
        debugDisableShadows = true;
        sem.dispose();
      });
    }

    testWidgets('directo cuenta $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false; // sombras reales (flutter_test las pinta como bloques)
      systemDark(tester);
      var status = 'trial';
      final api = directApi(dark: dark)
        ..on('GET', '/api/me/coach', (_) => {'adjustments': <Object>[], 'declined': <Object>[]})
        ..on('GET', '/api/me/subscription', (_) => {
          'status': status,
          'trialEndsAt': DateTime.now().add(Duration(days: status == 'trial' ? 9 : -2)).toIso8601String(),
        });
      await pumpApp(tester, api, size: size, textScale: scale);
      await tap(tester, find.byKey(const Key('tab-/progreso')));
      await _snap(tester, 'directo-progreso-$tag');
      await tap(tester, find.byKey(const Key('tab-/entreno')));
      await _snap(tester, 'directo-entreno-$tag');
      await go(tester, '/perfil');
      await tester.scrollUntilVisible(find.byKey(const Key('go-subscription')), 300, scrollable: find.byType(Scrollable).first);
      await _snap(tester, 'directo-cuenta-$tag');
      await tap(tester, find.byKey(const Key('go-subscription')));
      await _snap(tester, 'directo-suscripcion-prueba-$tag');
      Navigator.of(tester.element(find.byKey(const Key('my-subscription')))).pop();
      await settle(tester);
      status = 'lapsed';
      ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).invalidate(mySubscriptionProvider);
      await settle(tester);
      await tap(tester, find.byKey(const Key('go-subscription')));
      await _snap(tester, 'directo-suscripcion-vencida-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    testWidgets('profesional $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false; // sombras reales (flutter_test las pinta como bloques)
      await pumpApp(tester, proApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'pro-inicio-$tag');
      await go(tester, '/pro/solicitud/hr-andrea');
      await _snap(tester, 'pro-solicitud-$tag');
      await go(tester, '/pro/plan');
      await _snap(tester, 'pro-mi-plan-$tag');
      await go(tester, '/pro/perfil-publico');
      await _snap(tester, 'pro-perfil-publico-$tag');
      await go(tester, '/pro', push: false);
      await tap(tester, find.byKey(const Key('deck-open')));
      await _snap(tester, 'pro-propuesta-$tag');
      await go(tester, '/pro', push: false);
      await tap(tester, find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('idea-')).first);
      await _snap(tester, 'pro-hilo-$tag');
      await go(tester, '/pro/clientes', push: false);
      await _snap(tester, 'pro-clientes-$tag');
      await go(tester, '/pro/cliente/lucia?nombre=Lucía Fernández');
      await _snap(tester, 'pro-ficha-$tag');
      await go(tester, '/pro/mensajes', push: false);
      await _snap(tester, 'pro-mensajes-$tag');
      await go(tester, '/pro/mensajes/lucia');
      await _snap(tester, 'pro-chat-$tag');
      await go(tester, '/pro/biblioteca', push: false);
      await _snap(tester, 'pro-biblioteca-$tag');
      await tap(tester, find.text('Peso muerto rumano con mancuernas'));
      await _snap(tester, 'pro-ejercicio-$tag');
      // Se cierra la ficha tocando fuera (va en el navegador raíz).
      await tester.tapAt(const Offset(20, 20));
      await tester.pumpAndSettle();
      await tap(tester, find.text('Alimentos'));
      await _snap(tester, 'pro-biblioteca-alimentos-$tag');
      await tap(tester, find.byKey(const Key('food-f-arroz-pollo')));
      await _snap(tester, 'pro-alimento-$tag');
      await go(tester, '/pro/biblioteca', push: false);
      await tap(tester, find.text('Plantillas'));
      await _snap(tester, 'pro-biblioteca-plantillas-$tag');
      await tap(tester, find.byKey(const Key('template-tpl-fullbody')));
      await _snap(tester, 'pro-plantilla-rutina-$tag');
      await go(tester, '/pro/biblioteca/plantilla/tpl-deficit');
      await _snap(tester, 'pro-plantilla-dieta-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    // La web, /funciones/tu-marca: la app con los colores de cada espacio (Coach Rosa en azul; Coach Karla en
    // rosado y oscuro). Una sola medida, la del teléfono de la web.
    testWidgets('marca $tag', skip: !_on || tag != '412', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        final me = fixture('me') as Map<String, dynamic>;
        final ms = (me['memberships'] as List).cast<Map<String, dynamic>>();
        Map<String, dynamic> org(Map<String, dynamic> base, String id, String name, String color, String theme) => {
          ...base['org'] as Map<String, dynamic>,
          'id': id,
          'name': name,
          'kind': 'trainer',
          'brand': {'color': color, 'appTheme': theme, 'logoUrl': null},
        };
        final rosa = org(ms[1], 'org-rosa', 'Coach Rosa', '#2563eb', 'light');
        final rosaMe = {
          'user': {'id': 'rosa', 'name': 'Rosa Quispe', 'email': 'rosa@correo.pe', 'phone': null, 'image': null},
          'memberships': [
            {'org': rosa, 'role': 'owner', 'clientStatus': null, 'disciplines': ['training', 'nutrition']},
          ],
        };

        // 1. Crear el espacio: nombre, qué arma y el color azul.
        await pumpApp(tester, demoApi(), signedIn: false, size: size, textScale: scale);
        Future<void> type(String key, String text) async {
          await tester.ensureVisible(find.byKey(Key(key)));
          await tester.enterText(find.byKey(Key(key)), text);
          await settle(tester, 4);
        }

        await tap(tester, find.byKey(const Key('go-start')));
        await tap(tester, find.byKey(const Key('go-pro')));
        await type('signup-name', 'Rosa Quispe');
        await type('signup-email', 'rosa@correo.pe');
        await type('signup-password', 'clave-segura-1');
        await tap(tester, find.byKey(const Key('signup-submit')));
        await type('space-name', 'Coach Rosa');
        await tap(tester, find.byKey(const Key('discipline-both')));
        await tap(tester, find.byKey(const Key('space-color-#2563eb')));
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester, 10);
        await _snap(tester, 'marca-espacio');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));

        // 2. Su inicio, sus clientes y su biblioteca en azul.
        await pumpApp(tester, proApi()..on('GET', '/api/me', (_) => rosaMe), size: size, textScale: scale);
        await _snap(tester, 'marca-inicio');
        await go(tester, '/pro/clientes', push: false);
        await _snap(tester, 'marca-clientes');
        await go(tester, '/pro/biblioteca', push: false);
        await _snap(tester, 'marca-biblioteca');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));

        // 3. La invitación que le llega a su cliente, con su color.
        final invited = demoApi()
          ..on('GET', '/api/me', (_) => {'user': {'id': 'u-dan', 'name': 'Daniel Ríos', 'email': 'daniel@correo.pe', 'phone': null, 'image': null}, 'memberships': []})
          ..on('GET', '/api/public/invitations/inv-rosa', (_) => {
            'id': 'inv-rosa',
            'email': 'daniel@correo.pe',
            'role': 'client',
            'status': 'pending',
            'expiresAt': DateTime(2026, 12, 17, 12).toUtc().toIso8601String(),
            'org': {'name': 'Coach Rosa', 'kind': 'trainer', 'brand': {'color': '#2563eb', 'appTheme': 'light'}},
            'invitedBy': {'name': 'Rosa Quispe', 'image': null},
          });
        await pumpApp(tester, invited, signedIn: false, size: size, textScale: scale);
        await go(tester, '/invitacion/inv-rosa', push: false);
        await _snap(tester, 'marca-invitacion');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));

        // 4. Su ficha, en azul: «¿Te duele algo?».
        final client = demoApi()
          ..on('GET', '/api/me', (_) => {
            'user': {'id': 'u-dan', 'name': 'Daniel Ríos', 'email': 'daniel@correo.pe', 'phone': null, 'image': null},
            'memberships': [
              {'org': rosa, 'role': 'client', 'clientStatus': 'active'},
            ],
          })
          ..on('GET', '/api/me/profile/questions', (_) => [
            {
              'key': 'lesiones', 'index': 1, 'total': 3, 'title': '¿Te duele algo o tuviste alguna lesión?',
              'hint': 'La IA evita lo que te pueda hacer daño.',
              'fields': [
                {'key': 'injuries', 'kind': 'multi', 'label': 'Lesiones o molestias', 'optional': false, 'options': [
                  for (final (v, l) in const [('ninguna', 'Ninguna'), ('rodilla', 'Rodilla'), ('espalda_baja', 'Espalda baja'), ('hombro', 'Hombro'), ('tobillo', 'Tobillo'), ('muneca', 'Muñeca'), ('otra', 'Otra')])
                    {'value': v, 'label': l},
                ]},
                {'key': 'injuriesNote', 'kind': 'text', 'label': '¿Algo más que deba saber?', 'optional': true, 'placeholder': 'Por ejemplo: me operé el menisco en 2022'},
              ],
            },
            for (final (k, title) in const [('dias', '¿Cuántos días puedes entrenar?'), ('alergias', '¿Alguna alergia?')])
              {
                'key': k, 'index': 0, 'total': 0, 'title': title, 'hint': null,
                'fields': [
                  {'key': k, 'kind': 'single', 'label': title, 'optional': false, 'options': [
                    {'value': 'a', 'label': 'Sí'}, {'value': 'b', 'label': 'No'},
                  ]},
                ],
              },
          ]);
        await pumpApp(tester, client, size: size, textScale: scale);
        await go(tester, '/ficha', push: false);
        await tap(tester, find.text('Rodilla'));
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester, 10);
        await _snap(tester, 'marca-ficha');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));

        // 5. Lucía con Coach Karla en rosado y oscuro, y sus dos espacios.
        final lucia = clientApi()
          ..on('GET', '/api/me', (_) => {
            ...me,
            'memberships': [ms[1], ms[0]],
          });
        await pumpApp(tester, lucia, withServices: demo4, size: size, textScale: scale);
        await _snap(tester, 'hoy-oscuro');
        await tap(tester, find.byKey(const Key('org-chip')));
        await _snap(tester, 'organizaciones');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 5));
      });
    });

    testWidgets('cliente $tag', skip: !_on, (tester) async {
      _keepGoingOnOverflow();
      final sem = tester.ensureSemantics();
      debugDisableShadows = false; // sombras reales (flutter_test las pinta como bloques)
      await pumpApp(tester, clientApi(dark: dark), withServices: demo4, size: size, textScale: scale);
      await _snap(tester, 'cliente-hoy-$tag');
      await go(tester, '/entreno', push: false);
      await _snap(tester, 'cliente-entreno-$tag');
      await go(tester, '/hoy', push: false);
      await tap(tester, find.byKey(const Key('start-workout')));
      await _snap(tester, 'cliente-sesion-$tag');
      await go(tester, '/comer', push: false);
      await _snap(tester, 'cliente-comer-$tag');
      await go(tester, '/comer/foto');
      await _snap(tester, 'cliente-foto-$tag');
      await go(tester, '/progreso', push: false);
      await _snap(tester, 'cliente-progreso-$tag');
      await go(tester, '/progreso/checkin');
      await _snap(tester, 'cliente-checkin-$tag');
      await go(tester, '/mensajes', push: false);
      await _snap(tester, 'cliente-mensajes-$tag');
      debugDisableShadows = true;
      sem.dispose();
    });

    // «Mi ficha» desde Perfil (docs/app-ia/capturas/mi-ficha/).
    testWidgets('mi ficha $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        Future<void> tapR(Finder f) async {
          await reveal(tester, f);
          await tap(tester, f);
        }

        final api = clientApi(dark: dark);
        withFicha(api);
        await pumpApp(tester, api, withServices: demo4, size: size, textScale: scale);
        await go(tester, '/perfil');
        await reveal(tester, find.byKey(const Key('go-ficha')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('go-ficha'))), alignment: 0.4);
        await settle(tester);
        await _snap(tester, 'mf-01-perfil-$tag');
        await tap(tester, find.byKey(const Key('go-ficha')));
        await _snap(tester, 'mf-02-ficha-$tag');
        await reveal(tester, find.byKey(const Key('ficha-edit-body')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('ficha-edit-body'))), alignment: 0.9);
        await settle(tester);
        await _snap(tester, 'mf-03-ficha-abajo-$tag');
        await tapR(find.byKey(const Key('ficha-edit-body')));
        await _snap(tester, 'mf-04-cuerpo-$tag');
        Navigator.of(tester.element(find.byKey(const Key('ficha-sheet-save')))).pop();
        await settle(tester);
        await tapR(find.byKey(const Key('ficha-edit-place')));
        await _snap(tester, 'mf-05-lugar-$tag');
        Navigator.of(tester.element(find.byKey(const Key('ficha-sheet-save')))).pop();
        await settle(tester);
        await tapR(find.byKey(const Key('ficha-injury-inj-rodilla')));
        await _snap(tester, 'mf-06-lesion-confirmada-$tag');
        Navigator.of(tester.element(find.byKey(const Key('ficha-sheet-save')))).pop();
        await settle(tester);
        await tapR(find.byKey(const Key('ficha-injury-inj-hombro')));
        await _snap(tester, 'mf-07-lesion-propia-$tag');
        await tapR(find.byKey(const Key('ficha-injury-resolve')));
        await _snap(tester, 'mf-08-resuelta-$tag');
        await tester.pump(const Duration(seconds: 5));
        await tapR(find.byKey(const Key('ficha-injury-add')));
        await tapR(find.byKey(const Key('ficha-opt-joint-rodilla')));
        await tapR(find.byKey(const Key('ficha-opt-side-izquierda')));
        await tester.enterText(find.byKey(const Key('ficha-input-injury')), 'Me duele al correr más de 20 minutos');
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester);
        await _snap(tester, 'mf-09-agregar-$tag');
        Navigator.of(tester.element(find.byKey(const Key('ficha-sheet-save')))).pop();
        await settle(tester);
        await tester.pump(const Duration(seconds: 5));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Actualizar mi salud: el filtro de salud otra vez (docs/app-ia/capturas/salud/).
    testWidgets('salud $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        Future<void> tapR(Finder f) async {
          await reveal(tester, f);
          await tap(tester, f);
        }

        final api = directApi(dark: dark);
        withSalud(api, withFicha(api), status: 'self_attested', flags: ['bloodPressure']);
        await pumpApp(tester, api, withServices: demo4, size: size, textScale: scale);
        await go(tester, '/perfil');
        await tapR(find.byKey(const Key('go-ficha')));
        await reveal(tester, find.byKey(const Key('ficha-edit-health')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('ficha-edit-health'))), alignment: 0.6);
        await settle(tester);
        await _snap(tester, 'sa-01-ficha-$tag');
        await tapR(find.byKey(const Key('ficha-edit-health')));
        await _snap(tester, 'sa-02-preguntas-$tag');
        for (final k in ['heart', 'chestPain', 'dizziness', 'bloodPressure', 'joints', 'pregnancy']) {
          await tapR(find.byKey(Key('ficha-opt-parq-$k-${k == 'bloodPressure' || k == 'joints' ? 'si' : 'no'}')));
        }
        await reveal(tester, find.byKey(const Key('ficha-sheet-save')));
        await _snap(tester, 'sa-03-respondidas-$tag');
        await tapR(find.byKey(const Key('ficha-sheet-save')));
        await _snap(tester, 'sa-04-visto-bueno-$tag');
        await tap(tester, find.text('Lo consulto y vuelvo'));
        await tester.pump(const Duration(seconds: 5));
        await settle(tester);
        await reveal(tester, find.byKey(const Key('ficha-edit-health')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('ficha-edit-health'))), alignment: 0.6);
        await settle(tester);
        await _snap(tester, 'sa-05-pendiente-$tag');
        await tester.pump(const Duration(seconds: 5));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // La ficha del cliente para su profesional (docs/app-ia/capturas/ficha-cliente/).
    testWidgets('ficha del cliente $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        Future<void> tapR(Finder f) async {
          await reveal(tester, f);
          await tap(tester, f);
        }

        final api = proApi(role: 'trainer', dark: dark);
        withFicha(api, base: '/api/clients/lucia', injuriesBase: '/api/clients/lucia/injuries');
        var notes = 'Prefiere entrenar temprano. Viaja la última semana de diciembre.';
        api
          ..on('GET', '/api/clients/lucia', (_) => {'notes': notes})
          ..on('PATCH', '/api/clients/lucia', (r) => {'notes': notes = r.json['notes'] as String});
        await pumpApp(tester, api, withServices: demo4, size: size, textScale: scale);
        await go(tester, '/pro/cliente/lucia?nombre=Lucía Fernández');
        await reveal(tester, find.byKey(const Key('client-ficha')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('client-ficha'))), alignment: 0.5);
        await settle(tester);
        await _snap(tester, 'fc-01-cliente-$tag');
        await tapR(find.byKey(const Key('client-ficha-open')));
        await _snap(tester, 'fc-02-ficha-$tag');
        await reveal(tester, find.byKey(const Key('client-notes-edit')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('client-notes-edit'))), alignment: 0.9);
        await settle(tester);
        await _snap(tester, 'fc-03-notas-$tag');
        await tapR(find.byKey(const Key('client-notes-edit')));
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester);
        await _snap(tester, 'fc-04-editar-notas-$tag');
        Navigator.of(tester.element(find.byKey(const Key('client-notes-save')))).pop();
        await settle(tester);
        await tapR(find.byKey(const Key('ficha-injury-inj-rodilla')));
        await _snap(tester, 'fc-05-lesion-$tag');
        Navigator.of(tester.element(find.byKey(const Key('ficha-sheet-save')))).pop();
        await settle(tester);
        await tapR(find.byKey(const Key('ficha-edit-goal')));
        await _snap(tester, 'fc-06-objetivo-$tag');
        Navigator.of(tester.element(find.byKey(const Key('ficha-sheet-save')))).pop();
        await settle(tester);
        await tester.pump(const Duration(seconds: 5));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Pausar y reactivar a un cliente (docs/app-ia/capturas/pausar-cliente/).
    testWidgets('pausar cliente $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        final api = proApi(dark: dark);
        withPausa(api);
        withFicha(api, base: '/api/clients/$pausaLucia', injuriesBase: '/api/clients/$pausaLucia/injuries');
        await pumpApp(tester, api, withServices: withPausaServices, size: size, textScale: scale);
        await go(tester, '/pro/cliente/$pausaLucia?nombre=Lucía Fernández');
        await reveal(tester, find.byKey(const Key('client-pause')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('client-pause'))), alignment: 0.8);
        await settle(tester);
        await _snap(tester, 'pc-01-acceso-$tag');
        await tap(tester, find.byKey(const Key('client-pause')));
        await _snap(tester, 'pc-02-confirmar-$tag');
        await tap(tester, find.text('Pausar').last);
        await tester.pump(const Duration(seconds: 5));
        await settle(tester);
        await reveal(tester, find.byKey(const Key('client-paused')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('client-paused'))), alignment: 0);
        await settle(tester);
        await _snap(tester, 'pc-03-en-pausa-$tag');
        await reveal(tester, find.byKey(const Key('client-resume')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('client-resume'))), alignment: 0.8);
        await settle(tester);
        await _snap(tester, 'pc-04-reactivar-$tag');
        await go(tester, '/pro/clientes');
        await reveal(tester, find.byKey(const Key('clients-paused')));
        await settle(tester);
        await _snap(tester, 'pc-05-lista-$tag');
        await tester.pump(const Duration(seconds: 5));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Editar a mano una propuesta (docs/app-ia/capturas/propuesta-editar-a-mano/).
    testWidgets('propuesta editar a mano $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(dark: dark), withServices: demo4, size: size, textScale: scale);
        await go(tester, '/pro/propuesta/p-lucia-rodilla');
        await reveal(tester, find.byKey(const Key('proposal-edit-hand')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('proposal-edit-hand'))), alignment: 0.6);
        await settle(tester);
        // Lo que abre es la mesa de trabajo de siempre (capturas en edicion-directa/).
        await _snap(tester, 'pm-01-propuesta-$tag');
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 6));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Invitaciones sin aceptar en Clientes (docs/app-ia/capturas/invitaciones-pendientes/).
    testWidgets('invitaciones pendientes $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        Map<String, dynamic> inv(String id, String channel, {String? name, String? phone, String? email, int days = 5}) => {
          'id': id, 'email': email, 'channel': channel, 'name': name, 'phone': phone, 'role': 'client', 'status': 'pending',
          'expiresAt': DateTime(2026, 12, 12, 10, 24).add(Duration(days: days)).toUtc().toIso8601String(),
          'invitedBy': {'id': 'karla', 'name': 'Karla Mendoza'},
        };
        final api = proApi(dark: dark)
          ..on('GET', '/api/invitations', (_) => [
            inv('i-andrea', 'link', name: 'Andrea Salas', phone: '987 654 321'),
            inv('i-pedro', 'email', email: 'pedro@correo.pe', days: 1),
          ]);
        await pumpApp(tester, api, withServices: demo4, size: size, textScale: scale);
        await go(tester, '/pro/clientes', push: false);
        await reveal(tester, find.byKey(const Key('pending-invites')));
        await Scrollable.ensureVisible(tester.element(find.byKey(const Key('pending-invites'))), alignment: 0.3);
        await settle(tester);
        await _snap(tester, 'ip-01-lista-$tag');
        await tap(tester, find.byKey(const Key('pending-invite-i-andrea')));
        await _snap(tester, 'ip-02-whatsapp-$tag');
        await tap(tester, find.byKey(const Key('pending-invite-cancel')));
        await _snap(tester, 'ip-03-cancelar-$tag');
        await tap(tester, find.text('Dejarla'));
        await tap(tester, find.byKey(const Key('pending-invite-i-pedro')));
        await _snap(tester, 'ip-04-correo-$tag');
        await tester.pump(const Duration(seconds: 6));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Descartar un hilo abierto (docs/app-ia/capturas/hilos-descartar/).
    testWidgets('hilos descartar $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(dark: dark), withServices: demo4, size: size, textScale: scale);
        await go(tester, '/pro/hilos');
        await _snap(tester, 'hd-01-lista-$tag');
        await tap(tester, find.byKey(const Key('open-thread-discard-th-sofia')));
        await _snap(tester, 'hd-02-confirmar-$tag');
        await tap(tester, find.text('Descartar').last);
        await _snap(tester, 'hd-03-descartado-$tag');
        await tester.pump(const Duration(seconds: 6));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Plantillas a mano: cambiar nombre, duplicar y borrar (docs/app-ia/capturas/plantillas-editar/).
    testWidgets('plantillas editar $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(dark: dark), withServices: demo4, size: size, textScale: scale);
        await go(tester, '/pro/biblioteca/plantilla/tpl-fullbody');
        await tap(tester, find.byKey(const Key('template-menu')));
        await _snap(tester, 'pe-01-menu-$tag');
        await tap(tester, find.byKey(const Key('template-rename')));
        await tester.enterText(find.byKey(const Key('template-rename-field')), 'Full body para empezar');
        await settle(tester);
        await _snap(tester, 'pe-02-nombre-$tag');
        await tap(tester, find.byKey(const Key('template-rename-save')));
        await _snap(tester, 'pe-03-renombrada-$tag');
        await tester.pump(const Duration(seconds: 6));
        await settle(tester);
        await tap(tester, find.byKey(const Key('template-menu')));
        await tap(tester, find.byKey(const Key('template-duplicate')));
        await _snap(tester, 'pe-04-copia-$tag');
        await tester.pump(const Duration(seconds: 6));
        await settle(tester);
        await tap(tester, find.byKey(const Key('template-menu')));
        await tap(tester, find.byKey(const Key('template-delete')));
        await _snap(tester, 'pe-05-borrar-$tag');
        await tap(tester, find.text('Borrar').last);
        await _snap(tester, 'pe-06-biblioteca-$tag');
        await tester.pump(const Duration(seconds: 6));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Editar a mano una plantilla en la mesa de trabajo (docs/app-ia/capturas/plantilla-mesa/).
    testWidgets('plantilla mesa $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(dark: dark), withServices: demo4, size: size, textScale: scale);
        await go(tester, '/pro/biblioteca/plantilla/tpl-fullbody');
        await tap(tester, find.byKey(const Key('template-menu')));
        await _snap(tester, 'pm-01-menu-$tag');
        await tap(tester, find.byKey(const Key('template-edit')));
        await settle(tester, 30);
        await _snap(tester, 'pm-02-mesa-$tag');
        final row = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('row-')).first;
        await tester.ensureVisible(row);
        await settle(tester, 4);
        await tester.drag(row, const Offset(-600, 0));
        await settle(tester, 30);
        await tap(tester, find.text('Listo').last);
        await tester.ensureVisible(find.byKey(const Key('to-assign')));
        await settle(tester);
        await _snap(tester, 'pm-03-guardar-$tag');
        await tap(tester, find.byKey(const Key('to-assign')));
        await settle(tester, 30);
        await _snap(tester, 'pm-04-guardada-$tag');
        await tester.pump(const Duration(seconds: 6));
        debugDisableShadows = true;
        sem.dispose();
      });
    });

    // Editar a mano, sin la IA (docs/app-ia/capturas/edicion-directa/).
    testWidgets('edicion directa $tag', skip: !_on, (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 12, 10, 24)), () async {
        _keepGoingOnOverflow();
        final sem = tester.ensureSemantics();
        debugDisableShadows = false;
        systemDark(tester);
        await pumpApp(tester, proApi(role: 'trainer', dark: dark), withServices: demo4, size: size, textScale: scale);
        Future<void> show(Finder f, [double alignment = 0.2]) async {
          await reveal(tester, f);
          await Scrollable.ensureVisible(tester.element(f), alignment: alignment);
          await settle(tester);
        }

        // La ficha: «Editar» junto a la rutina que ya tiene.
        await go(tester, '/pro/cliente/lucia?nombre=Lucía Fernández');
        await show(find.byKey(const Key('client-edit-routine')), 0.5);
        await _snap(tester, 'ed-01-ficha-$tag');

        // El ajuste abre en la mesa de trabajo.
        await tap(tester, find.byKey(const Key('client-edit-routine')));
        await settle(tester, 30);
        await _snap(tester, 'ed-02-mesa-$tag');
        await show(find.byKey(const Key('row-a3')), 0.35);
        await _snap(tester, 'ed-03-filas-$tag');

        // Deslizar para quitar: el aviso con «Deshacer».
        await tester.drag(find.byKey(const Key('row-a2')), const Offset(-500, 0));
        await settle(tester, 20);
        await _snap(tester, 'ed-04-deshacer-$tag');
        await tap(tester, find.byKey(const Key('undo-snack-action')));

        // La fila abierta: peso, nota, cambiar por otro, quitar, listo.
        await tap(tester, find.byKey(const Key('row-a1')));
        await tap(tester, find.bySemanticsLabel('Más Peso'));
        await tap(tester, find.bySemanticsLabel('Más Peso'));
        await tester.enterText(find.byKey(const Key('editor-note')), 'Baja lento, 3 segundos');
        FocusManager.instance.primaryFocus?.unfocus();
        await show(find.byKey(const Key('editor-a1')), 0.05);
        await _snap(tester, 'ed-05-fila-abierta-$tag');
        await show(find.byKey(const Key('editor-done')), 0.7);
        await _snap(tester, 'ed-06-fila-abierta-pie-$tag');

        // Cambiar por cualquiera del catálogo: lo que no le conviene dice por qué.
        await tap(tester, find.byKey(const Key('editor-search')));
        await tester.enterText(find.byKey(const Key('catalog-search')), 'sentadilla');
        await settle(tester, 20);
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester);
        await _snap(tester, 'ed-07-catalogo-$tag');
        Navigator.of(tester.element(find.byKey(const Key('catalog-picker')))).pop();
        await settle(tester);
        await tap(tester, find.byKey(const Key('editor-done')));

        // Agregar al Día B uno que carga la rodilla: la advertencia, como con la IA.
        await tap(tester, find.byKey(const Key('add-row-B')));
        await tester.enterText(find.byKey(const Key('catalog-search')), 'barra');
        await settle(tester, 20);
        await tap(tester, find.byKey(const Key('pick-Sentadilla con barra')));
        await settle(tester, 20);
        await show(find.byKey(const Key('draft-edit')), 0.02);
        await _snap(tester, 'ed-08-advertencia-$tag');
        // Pide un motivo para aprobar: mejor deshacerlo.
        await tap(tester, find.byKey(const Key('undo-snack-action')));

        // Un día: nombre y día de la semana (se intercambia con el que lo tenía).
        await tap(tester, find.byKey(const Key('section-edit-B')));
        await tester.enterText(find.byKey(const Key('section-name')), 'Piernas');
        await tap(tester, find.byKey(const Key('weekday-1')));
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester);
        await _snap(tester, 'ed-09-dia-$tag');
        await tap(tester, find.byKey(const Key('section-save')));
        await tester.pump(const Duration(seconds: 7));
        await settle(tester);
        await show(find.byKey(const Key('add-section')), 0.6);
        await _snap(tester, 'ed-10-agregar-dia-$tag');

        // Ya hay cambios: aprobar y, aprobado, volver a editar sin el chat.
        await show(find.byKey(const Key('draft-edit')), 0.1);
        await tap(tester, find.byKey(const Key('draft-edit')));
        await _snap(tester, 'ed-11-listo-$tag');
        await tap(tester, find.byKey(const Key('to-assign')));
        await settle(tester, 30);
        await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(500, 0));
        await settle(tester, 40);
        await show(find.byKey(const Key('edit-plan')), 0.9);
        await _snap(tester, 'ed-12-aprobado-$tag');

        // La dieta en la mesa de trabajo.
        final ai = ProviderScope.containerOf(tester.element(find.byType(EasyGymApp))).read(servicesProvider).ai;
        final diet = await ai.editPlan('milagros', DraftKind.diet);
        await go(tester, '/pro/hilo?id=$diet&editar=1');
        await settle(tester, 30);
        await show(find.byKey(const Key('add-row-desayuno')), 0.5);
        await _snap(tester, 'ed-13-dieta-$tag');
        await tap(tester, find.byKey(const Key('section-edit-cena')));
        await _snap(tester, 'ed-14-comida-$tag');
        debugDisableShadows = true;
        sem.dispose();
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 7));
      });
    });
  }
}

/// Un espacio recién creado: sin plantillas de muestra, solo las que guarde la IA.
class _EmptyShelf extends FakeProRepository {
  @override
  Future<List<LibraryTemplate>> templates() async => List.of(shelf);
}
