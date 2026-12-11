import 'package:clock/clock.dart';
import 'package:intl/intl.dart';

import '../core/api/api_client.dart';
import '../models/json.dart';
import '../models/org.dart';
import 'ai_thread.dart' show equipmentLabel, listOfJson, muscleLabel;
import 'models.dart';
import 'repository.dart';

/// Lo del profesional contra la API: sus clientes, sus mensajes y el catálogo. Las propuestas y
/// los pedidos del catálogo llegan con la fase 3 (docs/API-IA.md §6 y §9): mientras, vacíos.
class ApiProRepository implements ProRepository {
  ApiProRepository(this.api);
  final ApiClient api;

  Me? _me;

  Future<Me> _who() async => _me ??= Me.fromJson(asJson(await api.get('/api/me')));

  Membership? _here(Me me) {
    for (final m in me.memberships) {
      if (m.org.id == api.orgId && m.isStaff) return m;
    }
    return null;
  }

  static String initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    return (parts.first[0] + (parts.length > 1 ? parts[1][0] : '')).toUpperCase();
  }

  static int? _daysSince(Object? iso) {
    final d = parseDate(iso);
    if (d == null) return null;
    return clock.now().difference(d).inDays;
  }

  Future<List<Json>> _clients() async => listOfJson(await api.get('/api/clients'));

  @override
  Future<ProHome> home() async {
    final me = await _who();
    final m = _here(me);
    final role = m?.role;
    // Qué arma aquí: el entrenador rutinas, el nutricionista dietas; dueño o admin, lo que tenga.
    final routines = role != Role.nutritionist && (m?.disciplines.isEmpty != false || m!.disciplines.contains('training'));
    final diets = role != Role.trainer && (m?.disciplines.isEmpty != false || m!.disciplines.contains('nutrition'));
    final ideas = <Idea>[];
    final attention = <Attention>[];
    for (final c in await _clients()) {
      final p = asJson(c['person']);
      final id = str(p['id']) ?? '';
      final name = str(p['name']) ?? '';
      final first = name.split(' ').first;
      if (routines && c['routine'] == null) {
        ideas.add(Idea(clientId: id, initials: initials(name), text: '$name no tiene rutina', action: 'Armar rutina', request: 'Rutina para $first'));
      } else if (diets && c['diet'] == null) {
        ideas.add(Idea(clientId: id, initials: initials(name), text: '$name necesita dieta', action: 'Armar dieta', request: 'Dieta para $first'));
      }
      final idle = _daysSince(c['lastWorkoutAt']);
      if (c['routine'] != null && idle != null && idle >= 7) {
        attention.add(Attention(clientId: id, name: name, since: '$idle d', reason: 'Sin entrenar hace $idle días', urgent: idle >= 14));
      }
    }
    attention.sort((a, b) => int.parse(b.since.split(' ').first).compareTo(int.parse(a.since.split(' ').first)));
    return ProHome(
      firstName: me.user.name.split(' ').first,
      ideas: ideas.take(3).toList(),
      proposals: const [],
      requests: const [],
      attention: attention.take(5).toList(),
    );
  }

  @override
  Future<List<ClientRow>> clients() async {
    final rows = <ClientRow>[];
    for (final c in await _clients()) {
      final p = asJson(c['person']);
      final name = str(p['name']) ?? '';
      final routine = c['routine'] is Map ? str(asJson(c['routine'])['name']) : null;
      final idle = _daysSince(c['lastWorkoutAt']);
      final (state, detail) = switch ((routine, idle)) {
        (null, _) => (ClientState.noPlan, 'Sin rutina'),
        (_, final d?) when d >= 7 => (ClientState.attention, 'Sin entrenar hace $d días'),
        (final r?, _) => (ClientState.onTrack, r),
      };
      rows.add(ClientRow(id: str(p['id']) ?? '', name: name, initials: initials(name), detail: detail, state: state));
    }
    return rows;
  }

  static String _when(Object? iso) {
    final d = parseDate(iso)?.toLocal();
    if (d == null) return '';
    final now = clock.now();
    if (DateUtils.isSameDay(d, now)) return DateFormat('H:mm').format(d);
    if (now.difference(d).inDays < 7) return DateFormat('EEE', 'es_PE').format(d).replaceAll('.', '');
    return DateFormat('d MMM', 'es_PE').format(d).replaceAll('.', '');
  }

  @override
  Future<List<Conversation>> conversations() async {
    final me = await _who();
    return [
      for (final t in listOfJson(await api.get('/api/threads')))
        () {
          final client = asJson(t['client']);
          final last = t['lastMessage'] is Map ? asJson(t['lastMessage']) : null;
          final mine = last != null && str(asJson(last['author'])['id']) == me.user.id;
          final name = str(client['name']) ?? '';
          return Conversation(
            clientId: str(client['id']) ?? '',
            name: name,
            initials: initials(name),
            last: last == null ? '' : '${mine ? 'Tú: ' : ''}${str(last['body']) ?? ''}',
            when: last == null ? '' : _when(last['createdAt']),
            unread: (t['unread'] as num?)?.toInt() ?? 0,
          );
        }(),
    ];
  }

  @override
  Future<List<ChatLine>> chat(String clientId) async {
    final list = listOfJson(await api.get('/api/threads/$clientId/messages', query: {'limit': 50}));
    final lines = [
      for (final m in list)
        ChatLine(
          mine: str(asJson(m['author'])['role']) != 'client',
          text: str(m['body']) ?? '',
          time: _when(m['createdAt']),
        ),
    ];
    return lines;
  }

  @override
  Future<void> sendMessage(String clientId, String text) => api.post('/api/threads/$clientId/messages', body: {'body': text});

  @override
  Future<List<LibraryItem>> library() async => [
    for (final e in listOfJson(await api.get('/api/exercises', query: {'limit': 300})))
      LibraryItem(
        name: str(e['name']) ?? '',
        detail: [muscleLabel(str(e['primaryMuscle'])), equipmentLabel(str(e['equipment'])), str(e['level']) ?? '']
            .where((s) => s.isNotEmpty)
            .join(' · '),
      ),
  ];

  // Llegan con la fase 3: hoy no hay propuestas ni pedidos que mostrar.
  @override
  Future<void> approve(String proposalId) async {}

  @override
  Future<void> discard(String proposalId) async {}

  @override
  Future<void> answerRequest(String requestId, {required bool accept}) async {}
}

/// Para no traer Material solo por una función.
abstract final class DateUtils {
  static bool isSameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;
}
