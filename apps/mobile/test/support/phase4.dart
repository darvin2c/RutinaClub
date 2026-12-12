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


/// Lucía, clienta de Gym Titan (la de la demo); con [dark], su gym en tema oscuro.
FakeApi clientApi({bool dark = false}) {
  final api = demoApi();
  // Empezar un día: la sesión con sus series vacías (la vez anterior, 40 × 8).
  api.on('POST', '/api/workouts', (r) {
      final dayId = r.json['routineDayId'];
      final routine = (fixture('plan') as Map<String, dynamic>)['routine'] as Map<String, dynamic>;
      final day = (routine['days'] as List).cast<Map<String, dynamic>>().firstWhere((d) => d['id'] == dayId);
      final exercises = (day['exercises'] as List).cast<Map<String, dynamic>>();
      return {
        'id': 'w1',
        'clientId': 'u1',
        'routineDayId': dayId,
        'dayName': day['name'],
        'startedAt': '2026-12-12T13:00:00Z',
        'finishedAt': null,
        'sets': [
          for (final e in exercises)
            for (var n = 1; n <= ((e['sets'] as num?)?.toInt() ?? 3); n++)
              {
                'id': '${e['id']}-$n',
                'routineExerciseId': e['id'],
                'exerciseId': (e['exercise'] as Map<String, dynamic>)['id'],
                'setNumber': n,
                'weightKg': null,
                'reps': null,
                'done': false,
                'previous': {'weightKg': 40, 'reps': 8},
              },
        ],
      };
    });
  final days = ((fixture('plan') as Map<String, dynamic>)['routine'] as Map<String, dynamic>)['days'] as List;
  for (final d in days.cast<Map<String, dynamic>>()) {
    for (final e in (d['exercises'] as List).cast<Map<String, dynamic>>()) {
      final id = (e['exercise'] as Map<String, dynamic>)['id'];
      api.on('GET', '/api/exercises/$id/history', (_) => {
        'record': {'weightKg': 45, 'reps': 6, 'date': '2026-12-01'},
        'sessions': [],
      });
    }
  }
  if (!dark) return api;
  final me = _me();
  api.on('GET', '/api/me', (_) => {
    ...me,
    'memberships': [
      for (final m in (me['memberships'] as List).cast<Map<String, dynamic>>())
        {...m, 'org': _dark(m['org'] as Map<String, dynamic>, true)},
    ],
  });
  return api;
}
