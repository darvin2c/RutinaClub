import 'package:easygym/catalog/fake.dart';
import 'package:easygym/pro/insights.dart';
import 'package:easygym/state/services.dart';

import 'fake_api.dart';

/// Lo común de las pruebas de la fase 4: Andrea (por su cuenta), Karla (profesional) y los
/// repositorios de muestra del catálogo, el cobro y el entrenador IA.
Map<String, dynamic> _me() => fixture('me') as Map<String, dynamic>;

Map<String, dynamic> _dark(Map<String, dynamic> org, bool dark) =>
    {...org, 'brand': {...org['brand'] as Map<String, dynamic>, 'appTheme': dark ? 'dark' : 'light'}};

/// Un espacio con la marca naranja clara por omisión (como manda la API un espacio personal).
Map<String, dynamic> _org(String id, String name, String kind) => {
  ...((_me()['memberships'] as List)[0]['org'] as Map<String, dynamic>),
  'id': id,
  'name': name,
  'kind': kind,
};

/// Andrea: entrena por su cuenta (espacio personal, visto bueno al día).
/// Con [dark], su espacio en tema oscuro.
FakeApi directApi({bool dark = false}) {
  final api = demoApi();
  api.on('GET', '/api/me', (_) => {
    'user': {'id': 'andrea', 'name': 'Andrea Quispe', 'email': 'andrea@demo.pe', 'phone': null, 'image': null},
    'memberships': [
      {'org': _dark(_org('o-personal', 'Andrea Quispe', 'personal'), dark), 'role': 'client', 'clientStatus': 'active'},
    ],
    'clearance': {'status': 'ok'},
  });
  return api;
}

/// Karla, con [role] en su espacio independiente.
/// Con [dark], su espacio en tema oscuro.
FakeApi proApi({String role = 'owner', bool dark = false}) {
  final api = demoApi();
  api.on('GET', '/api/me', (_) => {
    'user': {'id': 'karla', 'name': 'Karla Mendoza', 'email': 'karla@demo.pe', 'phone': null, 'image': null},
    'memberships': [
      {'org': _dark(_org('org-karla', 'Coach Karla', 'trainer'), dark), 'role': role, 'clientStatus': null, 'disciplines': ['training']},
    ],
  });
  return api;
}

/// Los repositorios de la fase 4 con los datos de muestra (como en el emulador con DEMO_FASE4).
Services Function(Services) demo4 = (b) => Services(
  api: b.api,
  secure: b.secure,
  local: b.local,
  push: b.push,
  pro: b.pro,
  ai: b.ai,
  dictation: b.dictation,
  insights: FakeInsightsRepository(),
  catalog: FakeCatalogRepository(pace: Duration.zero),
  billing: FakeBillingRepository(pace: Duration.zero),
  coach: FakeCoachRepository(pace: Duration.zero),
);

