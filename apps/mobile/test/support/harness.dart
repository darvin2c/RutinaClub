import 'package:easygym/app.dart';
import 'package:easygym/core/push.dart';
import 'package:easygym/core/storage/stores.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/food/photo_screen.dart';
import 'package:easygym/ui/fx/motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';

import 'fake_api.dart';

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
}) async {
  await tester.binding.setSurfaceSize(const Size(400, 860));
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
