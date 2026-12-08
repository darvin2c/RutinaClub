import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'core/api/api_client.dart';
import 'core/storage/stores.dart';
import 'state/services.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('es_PE');
  Intl.defaultLocale = 'es_PE';
  final services = Services(api: ApiClient(baseUrl: apiUrl), secure: SecureStore(), local: await PrefsStore.open());
  runApp(
    ProviderScope(
      retry: (_, _) => null,
      overrides: [servicesProvider.overrideWithValue(services)],
      child: const EasyGymApp(),
    ),
  );
}
