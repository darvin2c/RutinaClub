import 'dart:io';
import 'dart:ui' show SemanticsAction, Tristate;

import 'package:easygym/app.dart';
import 'package:easygym/core/push.dart';
import 'package:easygym/core/storage/stores.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/food/photo_screen.dart';
import 'package:easygym/ui/fx/motion.dart';
import 'package:flutter/rendering.dart' show SemanticsNode;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';

import 'fake_api.dart';

const pulido = bool.fromEnvironment('PULIDO');

/// Ningún botón sin toque para TalkBack: un Semantics(button, excludeSemantics) por encima del
/// InkWell/Pressable se lleva su acción, y el lector anuncia "botón" pero no lo puede abrir.
/// Requiere `tester.ensureSemantics()` en la prueba.
void expectButtonsActionable(WidgetTester tester, String where) {
  final dead = deadButtons(tester);
  expect(dead.join(' | '), isEmpty, reason: '$where: botones que TalkBack no puede tocar');
}

/// Los botones (habilitados) sin acción de toque en pantalla, por su etiqueta.
List<String> deadButtons(WidgetTester tester) {
  final root = tester.binding.renderViews.first.owner!.semanticsOwner!.rootSemanticsNode!;
  final dead = <String>[];
  void visit(SemanticsNode n) {
    final d = n.getSemanticsData();
    final f = d.flagsCollection;
    final enabled = f.isEnabled != Tristate.isFalse;
    if (f.isButton && enabled && !d.hasAction(SemanticsAction.tap)) dead.add(d.label.isEmpty ? d.tooltip : d.label);
    n.visitChildren((c) {
      visit(c);
      return true;
    });
  }

  visit(root);
  return [for (final l in dead) l.replaceAll('\n', ' ')];
}

/// Carga las fuentes de la app (y los íconos) en lugar de Ahem: para medir como en el teléfono
/// (cuántas tarjetas entran) o para las capturas. Una vez por archivo, en setUpAll.
Future<void> loadAppFonts() async {
  Future<void> load(String family, String path) async {
    final bytes = await File(path).readAsBytes();
    await (FontLoader(family)..addFont(Future.value(ByteData.view(bytes.buffer)))).load();
  }

  await load('Manrope', 'assets/fonts/Manrope-Variable.ttf');
  await load('Bricolage Grotesque', 'assets/fonts/BricolageGrotesque-Variable.ttf');
  await load('Figtree', 'assets/fonts/Figtree-Variable.ttf');
  final root = Platform.environment['FLUTTER_ROOT'] ?? '';
  await load('MaterialIcons', '$root/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf');
}

Future<void> initFormats() async {
  await initializeDateFormatting('es_PE');
  Intl.defaultLocale = 'es_PE';
}

/// La app completa con la API simulada. Con [signedIn] arranca con el token de Lucía guardado.
Future<Services> pumpApp(
  WidgetTester tester,
  FakeApi api, {
  bool signedIn = true,
  KeyValueStore? local,
  PickImage? pickImage,
  PushService? push,
  Services Function(Services base)? withServices,
  Size? size,
  double? textScale,
}) async {
  // Con --dart-define=PULIDO=true toda la suite corre a 360 dp y con la letra al 130 % (la barrida
  // del pulido: cada desborde sale con "The relevant error-causing widget was: … archivo:línea").
  final s = size ?? (pulido ? const Size(360, 740) : const Size(400, 860));
  await tester.binding.setSurfaceSize(s);
  final scale = textScale ?? (pulido ? 1.3 : null);
  if (scale != null) {
    tester.platformDispatcher.textScaleFactorTestValue = scale;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  }
  if (pulido) _reportOverflows(tester);
  Shown.forget();
  addTearDown(() => tester.binding.setSurfaceSize(null));
  final base = fakeServices(api, secure: MemoryStore({if (signedIn) 'auth.token': 'tok-123'}), local: local, push: push);
  // Una prueba puede cambiar repositorios (p. ej. los de muestra de la fase 4).
  final services = withServices == null ? base : withServices(base);
  await tester.pumpWidget(
    ProviderScope(
      retry: (_, _) => null,
      overrides: [
        servicesProvider.overrideWithValue(services),
        if (pickImage != null) pickImageProvider.overrideWithValue(pickImage),
      ],
      child: const EasyGymApp(),
    ),
  );
  await settle(tester);
  return services;
}

/// Deja correr los pedidos simulados y las animaciones (sin esperar timers periódicos).
Future<void> settle(WidgetTester tester, [int frames = 20]) async {
  for (var i = 0; i < frames; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

/// Desplaza la lista [list] hasta que aparezca [finder] (las listas se construyen a medida).
Future<void> scrollTo(WidgetTester tester, Finder finder, Key list) async {
  await tester.scrollUntilVisible(
    finder,
    150,
    scrollable: find.descendant(of: find.byKey(list), matching: find.byType(Scrollable)).first,
  );
  await settle(tester, 4);
}

/// Mantiene presionado [finder] (el ✓ de una serie se completa así).
Future<void> hold(WidgetTester tester, Finder finder, {Duration duration = const Duration(milliseconds: 700)}) async {
  final g = await tester.startGesture(tester.getCenter(finder));
  for (var t = Duration.zero; t < duration; t += const Duration(milliseconds: 50)) {
    await tester.pump(const Duration(milliseconds: 50));
  }
  await g.up();
  await tester.pump();
}

/// En el barrido (PULIDO=true) cada desborde se anuncia en el momento, con su `lib/…:línea`: al
/// final de la prueba el árbol ya se desmontó y Flutter lo reporta sin ubicación. La CI cuenta
/// estas líneas (tool/barrido.sh) y falla con una sola.
void _reportOverflows(WidgetTester tester) {
  final prev = FlutterError.onError;
  FlutterError.onError = (d) {
    final text = d.toString();
    if (text.contains('overflowed by')) {
      final at = RegExp(r'lib/[\w/]+\.dart:\d+').firstMatch(text)?.group(0) ?? 'sin ubicación';
      final by = RegExp(r'overflowed by [\d.]+ pixels on the \w+').firstMatch(text)?.group(0) ?? '';
      // ignore: avoid_print
      print('DESBORDE $at · $by · ${tester.testDescription}');
    }
    prev?.call(d);
  };
  addTearDown(() => FlutterError.onError = prev);
}
