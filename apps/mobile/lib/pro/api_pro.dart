import 'package:clock/clock.dart';
import 'package:intl/intl.dart';

import '../core/api/api_client.dart';
import '../models/diet.dart';
import '../models/training.dart';
import '../models/json.dart';
import '../models/org.dart';
import 'ai_thread.dart' show equipmentLabel, listOfJson, muscleLabel;
import 'library.dart';
import 'threads.dart';
import 'models.dart';
import 'proposals.dart';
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
    final home = homeFromInbox(asJson(await api.get('/api/ai/inbox')), routines: routines, diets: diets);
    return home.firstName.isEmpty
        ? ProHome(
            firstName: me.user.name.split(' ').first,
            summary: home.summary,
            ideas: home.ideas,
            proposals: home.proposals,
            proposalsTotal: home.proposalsTotal,
            requests: home.requests,
            attention: home.attention,
          )
        : home;
  }

  @override
  Future<List<ClientRow>> clients() async {
    final rows = <ClientRow>[];
    for (final c in await _clients()) {
      final p = asJson(c['person']);
      final name = str(p['name']) ?? '';
      final routine = c['routine'] is Map ? str(asJson(c['routine'])['name']) : null;
      final idle = _daysSince(c['lastWorkoutAt']);
      // El estado lo da la API (#58, según quién mira); si no viene, se deduce de la rutina y del último entreno.
      final (state, detail) = switch ((clientStateFromApi(c['state']), routine, idle)) {
        (final s?, _, _) => (s, str(c['stateDetail']) ?? routine ?? 'Al día'),
        (null, null, _) => (ClientState.noPlan, 'Sin rutina'),
        (null, _, final d?) when d >= 7 => (ClientState.attention, 'Sin entrenar hace $d días'),
        (null, final r?, _) => (ClientState.onTrack, r),
      };
      rows.add(
        ClientRow(
          id: str(p['id']) ?? '',
          name: name,
          initials: initials(name),
          detail: detail,
          state: state,
          // El estado efectivo de la API: con fecha de fin aún por llegar, sigue activo.
          paused: str(c['status']) == 'inactive',
        ),
      );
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
          suggested: m['suggestionId'] != null,
        ),
    ];
    return lines;
  }

  @override
  Future<void> sendMessage(String clientId, String text, {String? suggestionId, bool suggestionEdited = false}) =>
      api.post(
        '/api/threads/$clientId/messages',
        body: {'body': text, if (suggestionId != null) ...{'suggestionId': suggestionId, 'suggestionEdited': suggestionEdited}},
      );

  @override
  Future<List<LibraryItem>> library() async => [
    for (final e in listOfJson(await api.get('/api/exercises', query: {'limit': 300})))
      LibraryItem(
        name: str(e['name']) ?? '',
        detail: [muscleLabel(str(e['primaryMuscle'])), equipmentLabel(str(e['equipment'])), str(e['level']) ?? '']
            .where((s) => s.isNotEmpty)
            .join(' · '),
        exercise: Exercise.fromJson(e),
      ),
  ];

  @override
  Future<LibraryPage<Food>> foods(String q, {String? cursor}) async {
    try {
      final r = await api.dio.get<dynamic>('/api/foods', queryParameters: {
        if (q.trim().isNotEmpty) 'q': q.trim(),
        'limit': 30,
        'cursor': ?cursor,
      });
      return LibraryPage([for (final j in listOfJson(r.data)) Food.fromJson(j)], nextCursor: r.headers.value('x-next-cursor'));
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  @override
  Future<void> discardThread(String threadId) async => api.delete('/api/ai/threads/${Uri.encodeComponent(threadId)}');

  @override
  Future<List<OpenThread>> openThreads() async {
    final lists = await Future.wait([
      for (final status in ['open', 'waiting_client'])
        api.get('/api/ai/threads', query: {'status': status, 'limit': 50}),
    ]);
    final all = [
      for (final l in lists)
        for (final j in listOfJson(l))
          // Como `Inbox.drafts`: el entrenador IA del directo no es de un profesional, y el ajuste que nace de una
          // propuesta ya está en «Por aprobar».
          if (str(j['kind']) != 'coach' && j['proposalId'] == null) OpenThread.fromJson(j),
    ]
      ..sort((a, b) => b.lastActivityAt.compareTo(a.lastActivityAt));
    return all;
  }

  @override
  Future<List<LibraryTemplate>> templates() async {
    final [routines, diets] = await Future.wait([api.get('/api/routines'), api.get('/api/diets')]);
    return [
      // Sin cliente también hay borradores: solo las marcadas como plantilla.
      for (final j in listOfJson(routines))
        if (j['isTemplate'] == true) LibraryTemplate.routine(Routine.fromJson(j)),
      for (final j in listOfJson(diets))
        if (j['isTemplate'] == true) LibraryTemplate.diet(Diet.fromJson(j)),
    ];
  }

  static String _templatePath(LibraryTemplate t) =>
      '/api/${t.kind == TemplateKind.routine ? 'routines' : 'diets'}/${Uri.encodeComponent(t.id)}';

  static LibraryTemplate _template(TemplateKind kind, Object? raw) => kind == TemplateKind.routine
      ? LibraryTemplate.routine(Routine.fromJson(asJson(raw)))
      : LibraryTemplate.diet(Diet.fromJson(asJson(raw)));

  @override
  Future<LibraryTemplate> renameTemplate(LibraryTemplate t, String name) async =>
      _template(t.kind, await api.patch(_templatePath(t), body: {'name': name}));

  @override
  Future<LibraryTemplate> duplicateTemplate(LibraryTemplate t) async =>
      _template(t.kind, await api.post('${_templatePath(t)}/duplicate'));

  @override
  Future<void> deleteTemplate(LibraryTemplate t) async => api.delete(_templatePath(t));

  @override
  Future<Proposal> proposal(String proposalId) async => proposalFromJson(asJson(await api.get('/api/ai/proposals/$proposalId')));

  static ProposalOutcome _outcome(Object? raw) {
    final j = asJson(raw);
    final p = j['proposal'] is Map ? asJson(j['proposal']) : j;
    return ProposalOutcome(status: str(p['status']) ?? '', note: str(p['clientNote']));
  }

  @override
  Future<ProposalOutcome> approve(String proposalId, {String? clientNote, required String key}) async => _outcome(
    await api.post('/api/ai/proposals/$proposalId/approve', body: {'idempotencyKey': key, 'clientNote': ?clientNote}),
  );

  @override
  Future<ProposalOutcome> discard(String proposalId, {String reason = 'no_aplica', String? note}) async =>
      _outcome(await api.post('/api/ai/proposals/$proposalId/discard', body: {'reason': reason, 'note': ?note}));

  @override
  Future<String> editProposal(String proposalId) async {
    final j = asJson(await api.post('/api/ai/proposals/$proposalId/edit'));
    return str(asJson(j['thread'])['id']) ?? '';
  }
}

/// Para no traer Material solo por una función.
abstract final class DateUtils {
  static bool isSameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;
}
