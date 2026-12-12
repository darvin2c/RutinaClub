import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'catalog/fake.dart';
import 'catalog/repository.dart';
import 'core/api/api_client.dart';
import 'core/device.dart';
import 'core/dictation.dart';
import 'core/push.dart';
import 'core/storage/stores.dart';
import 'pro/api_ai.dart';
import 'pro/api_pro.dart';
import 'pro/fake.dart' show FakeDictation;
import 'pro/insights.dart';
import 'state/services.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('es_PE');
  Intl.defaultLocale = 'es_PE';
  final api = ApiClient(baseUrl: apiUrl);
  final agent = await appUserAgent();
  if (agent != null) api.dio.options.headers['User-Agent'] = agent;
  final push = await FirebasePush.start();
  final services = Services(
    api: api,
    secure: SecureStore(),
    local: await PrefsStore.open(),
    push: push,
    pro: ApiProRepository(api),
    ai: ApiAiRepository(api),
    insights: ApiInsightsRepository(api),
    // Con `--dart-define=DEMO_FASE4=true`, los datos de muestra del prototipo (para compararlo en
    // el emulador); una cuenta real nunca ve profesionales inventados.
    catalog: demoFase4 ? FakeCatalogRepository() : ApiCatalogRepository(api),
    billing: demoFase4 ? FakeBillingRepository() : ApiBillingRepository(api),
    coach: demoFase4 ? FakeCoachRepository() : ApiCoachRepository(api),
    // El dictado del teléfono; en la demo del prototipo, el pedido de Sofía escrito solo.
    dictation: demoFase4 ? FakeDictation() : DeviceDictation(),
  );
  runApp(
    ProviderScope(
      retry: (_, _) => null,
      overrides: [servicesProvider.overrideWithValue(services)],
      child: const EasyGymApp(),
    ),
  );
}
