import 'dart:convert';
import 'dart:io';

import 'package:easygym/pro/api_ai.dart';
import 'package:easygym/pro/api_pro.dart';
import 'package:easygym/state/services.dart';

import 'fake_api.dart';

/// La app del profesional contra la API simulada con respuestas reales: las de
/// `test/fixtures/api/pro/` las grabé de la API local con la semilla demo, como Karla en Gym Titan
/// (12 dic 2026); el hilo y su stream son los de `test/fixtures/ai/` (una generación real de la
/// fase 2). Así las pruebas ejercitan los repositorios de producción (`ApiProRepository`,
/// `ApiAiRepository`, `ApiInsightsRepository`) y no los falsos.

Object? proFixture(String name) => jsonDecode(File('test/fixtures/api/pro/$name.json').readAsStringSync());
Object? aiFixture(String name) => jsonDecode(File('test/fixtures/ai/$name').readAsStringSync());

const gymTitan = '01a26807-dd1a-7c03-a262-28c1e6327a0d';
const luciaId = '01a26807-dd04-7a4a-bd02-b5e0dbc4bd23';

/// La primera propuesta del inbox (la de Lucía: press inclinado estancado).
const luciaProposal = '01a26811-c399-78fc-8b69-cb14acf6bb15';

/// El hilo grabado de punta a punta en la API local («Rutina para Sofía, 3 días, cuida su rodilla»:
/// la IA preguntó lesiones y dónde entrena, se le respondió Rodilla y Gym, y armó el borrador), y
/// la fila del Día A que se edita (Press de banca plano con mancuernas). Grabado en cadena: el hilo
/// en la versión 7, la edición que da la 8, deshacer que da la 9 y el 409 de editar la 7 otra vez.
const hiloId = '01a26a73-2220-7aee-95b3-8d51404ae427';
const hiloDraft = '01a26a73-2225-7e69-9caa-c129e8344e30';
const hiloRow = 'r_d1e6f9dac55b';

/// Sofía en la base de hoy (la que reconoce el pedido del hilo de `test/fixtures/ai/thread.json`).
const sofiaId = '01a26807-dd13-7640-a643-19d287e33d5e';

/// [staleDraft]: la primera edición del borrador choca con otro cambio (el 409 real de la API).
FakeApi realProApi({bool staleDraft = false}) {
  final api = demoApi();
  final me = proFixture('me')! as Map<String, dynamic>;
  // Karla es entrenadora en Gym Titan y dueña de su espacio: la prueba entra a Gym Titan.
  me['memberships'] = [
    for (final m in me['memberships'] as List)
      if ((m as Map)['org']['id'] == gymTitan) m,
  ];
  final thread = aiFixture('thread.json')! as Map<String, dynamic>;
  final threadId = thread['id'] as String;
  api
    ..on('GET', '/api/me', (_) => me)
    ..on('GET', '/api/clients', (_) => proFixture('clients'))
    // Después de aprobar, la API ya no trae esa propuesta (lo grabé así: antes y después de aprobar).
    ..on('GET', '/api/ai/inbox', (_) => proFixture(api.calls('POST', '/api/ai/proposals/$luciaProposal/approve').isEmpty ? 'inbox' : 'inbox-after'))
    ..on('GET', '/api/threads', (_) => proFixture('threads'))
    ..on('GET', '/api/exercises', (_) => proFixture('exercises'))
    ..on('GET', '/api/foods', (_) => proFixture('foods'))
    ..on('GET', '/api/routines', (_) => proFixture('routines'))
    ..on('GET', '/api/diets', (_) => proFixture('diets'))
    ..on('GET', '/api/ai/threads', (_) => proFixture('ai-threads-open'))
    ..on('GET', '/api/ai/proposals/$luciaProposal', (_) => proFixture('proposal'))
    ..on('POST', '/api/ai/proposals/$luciaProposal/approve', (_) => proFixture('approve'))
    ..on('GET', '/api/threads/$luciaId/messages', (_) => proFixture('messages-lucia'))
    ..on('GET', '/api/threads/$luciaId/suggestion', (_) => proFixture('suggestion-lucia'))
    ..on('POST', '/api/threads/$luciaId/messages', (_) => FakeResponse(201, proFixture('send-message-lucia')))
    ..on('POST', '/api/ai/requests/parse', (_) => proFixture('parse'))
    ..on('GET', '/api/clients/$luciaId', (_) => proFixture('client-lucia'))
    ..on('GET', '/api/clients/$luciaId/progress/summary', (_) => proFixture('progress-summary-lucia'))
    ..on('GET', '/api/checkins', (_) => proFixture('checkins-lucia'))
    ..on('GET', '/api/progress', (_) => proFixture('progress-lucia'))
    // Crear el hilo: la API responde el hilo (sin sus mensajes, que se leen aparte) y el run en
    // X-Run-Id; luego la app lo lee entero y escucha su stream.
    ..on('POST', '/api/ai/threads', (_) => FakeResponse(201, {...thread}..remove('messages'), {'x-run-id': 'run-1'}))
    ..on('GET', '/api/ai/threads/$threadId', (_) => thread)
    ..on(
      'GET',
      '/api/ai/threads/$threadId/stream',
      (_) => FakeRaw(File('test/fixtures/ai/stream-generate.txt').readAsStringSync()),
    )
    // El hilo de Sofía ya terminado: el stream solo dice que no hay nada corriendo.
    ..on('GET', '/api/ai/threads/$hiloId', (_) => proFixture('hilo'))
    ..on('GET', '/api/ai/threads/$hiloId/stream', (_) => FakeRaw(File('test/fixtures/api/pro/hilo-stream.txt').readAsStringSync()))
    ..on('GET', '/api/ai/drafts/$hiloDraft/rows/$hiloRow/alternatives', (_) => proFixture('hilo-alternatives'))
    ..on(
      'PATCH',
      '/api/ai/drafts/$hiloDraft/rows/$hiloRow',
      (_) => staleDraft && api.calls('PATCH', '/api/ai/drafts/$hiloDraft/rows/$hiloRow').length == 1
          ? FakeResponse(409, proFixture('hilo-patch-stale'))
          : proFixture('hilo-patch'),
    )
    ..on('POST', '/api/ai/drafts/$hiloDraft/undo', (_) => proFixture('hilo-undo'));
  return api;
}

/// Los servicios con los repositorios de producción del profesional sobre la API simulada.
Services withRealPro(Services b) => Services(
  api: b.api,
  secure: b.secure,
  local: b.local,
  push: b.push,
  pro: ApiProRepository(b.api),
  ai: ApiAiRepository(b.api),
  dictation: b.dictation,
  insights: b.insights,
  catalog: b.catalog,
  billing: b.billing,
  coach: b.coach,
);
