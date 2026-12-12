import 'dart:convert';

import 'fake_api.dart';

/// La ficha de [base] (`/api/me/...` o `/api/clients/:id/...`) con estado: cada cambio se aplica y se
/// devuelve como la API. Las lesiones nuevas toman el id `inj-nueva-N`.
Map<String, dynamic> withFicha(FakeApi api, {String base = '/api/me', String injuriesBase = '/api/me/injuries'}) {
  final profile = jsonDecode(jsonEncode(fixture('profile'))) as Map<String, dynamic>;
  final injuries = profile['injuries'] as List;
  void injuryRoute(String id) => api.on('PATCH', '$injuriesBase/$id', (r) {
    final i = injuries.cast<Map<String, dynamic>>().firstWhere((x) => x['id'] == id);
    if (r.json['status'] == 'resuelta' && base == '/api/me' && i['confirmedBy'] != null && i['status'] == 'activa') {
      return const FakeResponse(403, {
        'error': {'code': 'forbidden', 'message': 'Esta la confirmó tu profesional.', 'details': {'reason': 'INJURY_CONFIRMED'}},
      });
    }
    for (final k in ['status', 'description']) {
      if (r.json[k] != null) i[k] = r.json[k];
    }
    return profile;
  });
  for (final i in injuries) {
    injuryRoute((i as Map)['id'] as String);
  }
  var added = 0;
  api
    ..on('GET', '$base/profile', (_) => profile)
    ..on('PATCH', '$base/profile', (r) {
      for (final e in r.json.entries) {
        if (e.key == 'equipment') {
          profile['equipment'] = e.value;
        } else {
          profile[e.key] = e.value;
        }
      }
      return profile;
    })
    ..on('POST', injuriesBase, (r) {
      final id = 'inj-nueva-${++added}';
      injuries.insert(0, {
        'id': id,
        'joint': r.json['joint'],
        'side': r.json['side'],
        'description': r.json['description'],
        'since': null,
        'status': 'activa',
        'source': base == '/api/me' ? 'cliente' : 'profesional',
        'confirmedBy': null,
        'createdAt': '2026-12-12T10:00:00-05:00',
      });
      injuryRoute(id);
      return FakeResponse(201, profile);
    });
  return profile;
}

const _parqOrder = ['heart', 'chestPain', 'dizziness', 'bloodPressure', 'joints', 'pregnancy'];

/// El filtro de salud de [profile] con estado y la regla de la API: con las mismas respuestas no cambia nada; un
/// «sí» nuevo vuelve a pedir el visto bueno; si solo se quitan marcas, sigue lo que había.
void withSalud(FakeApi api, Map<String, dynamic> profile, {String status = 'clear', List<String> flags = const []}) {
  profile['parq'] = {
    'status': status,
    'flags': flags,
    'attestedAt': status == 'self_attested' ? '2026-12-01T10:00:00.000-05:00' : null,
  };
  api
    ..on('PUT', '/api/me/parq', (r) {
      final prev = profile['parq'] as Map<String, dynamic>;
      final before = (prev['flags'] as List).cast<String>();
      final yes = [for (final k in _parqOrder) if (r.json[k] == true) k];
      final added = yes.where((k) => !before.contains(k));
      final removed = before.where((k) => !yes.contains(k));
      if (added.isEmpty && removed.isEmpty) return prev;
      final st = yes.isEmpty ? 'clear' : (added.isNotEmpty ? 'needs_clearance' : prev['status']);
      profile['parq'] = {'status': st, 'flags': yes, 'attestedAt': st == 'self_attested' ? prev['attestedAt'] : null};
      return profile['parq'];
    })
    ..on('POST', '/api/me/clearance/attest', (_) {
      final p = profile['parq'] as Map<String, dynamic>;
      if (p['status'] == 'needs_clearance') {
        profile['parq'] = {...p, 'status': 'self_attested', 'attestedAt': '2026-12-12T10:05:00.000-05:00'};
      }
      return profile['parq'];
    });
}
