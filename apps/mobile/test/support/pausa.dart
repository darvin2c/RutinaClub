import 'dart:convert';
import 'dart:io';

import 'package:easygym/core/api/api_client.dart';
import 'package:easygym/models/json.dart';
import 'package:easygym/pro/insights.dart';
import 'package:easygym/state/services.dart';

import 'fake_api.dart';
import 'phase4.dart';
import 'pro_api.dart';

/// Respuestas reales de pausar y reactivar a Lucía, grabadas como dueno@demo.pe (`fixtures/api/pausa/`).
Json pausaFixture(String name) =>
    (jsonDecode(File('test/fixtures/api/pausa/$name.json').readAsStringSync()) as Map).cast();

/// El id real de Lucía en las respuestas grabadas.
final pausaLucia = pausaFixture('lista-antes')['person']['id'] as String;

/// La ficha del cliente desde la API (para leer su estado); lo demás, de muestra.
class SheetFromApi extends FakeInsightsRepository {
  SheetFromApi(this.api);
  final ApiClient api;

  @override
  Future<ClientSheet> client(String clientId) => ApiInsightsRepository(api).client(clientId);
}

/// Los repositorios del profesional sobre la API simulada, con la ficha del cliente leída de la API.
Services withPausaServices(Services b) {
  final s = withRealPro(demo4(b));
  return Services(
    api: s.api,
    secure: s.secure,
    local: s.local,
    push: s.push,
    pro: s.pro,
    ai: s.ai,
    dictation: s.dictation,
    insights: SheetFromApi(s.api),
    catalog: s.catalog,
    billing: s.billing,
    coach: s.coach,
  );
}

/// Lucía (activa o en pausa) y Carlos, siempre activo; el PATCH cambia su estado como la API.
void withPausa(FakeApi api, {bool paused = false}) {
  var isPaused = paused;
  final carlos = {
    ...pausaFixture('lista-antes'),
    'person': {...(pausaFixture('lista-antes')['person'] as Map<String, dynamic>), 'id': 'carlos', 'name': 'Carlos Huamán'},
  };
  api
    ..on('GET', '/api/clients', (_) => [carlos, pausaFixture(isPaused ? 'lista-pausada' : 'lista-antes')])
    ..on('GET', '/api/clients/$pausaLucia', (_) => pausaFixture(isPaused ? 'pausada' : 'reactivada'))
    ..on('PATCH', '/api/clients/$pausaLucia', (r) {
      isPaused = r.json['status'] == 'inactive';
      return pausaFixture(isPaused ? 'pausada' : 'reactivada');
    });
}
