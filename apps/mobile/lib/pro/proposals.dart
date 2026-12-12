import '../catalog/models.dart' show HireRequest;
import 'package:clock/clock.dart' as time;
import 'package:intl/intl.dart';

import '../core/format.dart';
import '../models/json.dart';
import 'ai_thread.dart';
import 'models.dart';

/// Propuestas de la IA y el Inicio del profesional, tal como llegan de la API (docs/API-IA.md §6.4).

const _kindLabels = {
  'routine_adjust': 'Ajuste',
  'diet_adjust': 'Ajuste de dieta',
  'progression': 'Progresión',
  'change_request': 'Pedido de cambio',
  'review_inherited_plan': 'Plan heredado',
};

String _dayMonth(DateTime d) => DateFormat('d MMM', locale).format(d).replaceAll('.', '');

String _kg(num v) => v == v.roundToDouble() ? '${v.round()}' : v.toStringAsFixed(1).replaceAll('.', ',');

/// "En su check-in del martes", "En un mensaje del 3 dic", "En su pedido".
String _quoteSource(String? source, DateTime? date) {
  final when = date == null ? '' : (clockNowDiff(date) < 7 ? ' del ${weekdayName(date.weekday)}' : ' del ${_dayMonth(date)}');
  return switch (source) {
    'checkin' => 'En su check-in$when',
    'message' => 'En un mensaje$when',
    _ => 'En su pedido',
  };
}

int clockNowDiff(DateTime d) => time.clock.now().difference(d).inDays.abs();

Evidence? evidenceFromJson(Json j) {
  final exercise = str(asJson(j['exercise'])['name']) ?? '';
  switch (str(j['type'])) {
    case 'sets_incomplete':
      final sessions = listOfJson(j['sessions']);
      final done = sessions.fold<int>(0, (a, s) => a + ((s['done'] as num?)?.toInt() ?? 0));
      final planned = sessions.fold<int>(0, (a, s) => a + ((s['planned'] as num?)?.toInt() ?? 0));
      final day = str(j['dayName']);
      return Evidence(
        kind: EvidenceKind.sets,
        text: 'Hizo $done de $planned series de ${exercise.toLowerCase()} en las ${sessions.length} últimas sesiones${day == null ? '' : ' de $day'}',
        chips: [
          for (final s in sessions)
            if (parseDate(s['date']) case final d?)
              (label: _dayMonth(d), ok: ((s['done'] as num?) ?? 0) >= ((s['planned'] as num?) ?? 1)),
        ],
      );
    case 'quote':
      final text = str(j['text']) ?? '';
      if (text.isEmpty) return null;
      return Evidence(kind: EvidenceKind.quote, text: '${_quoteSource(str(j['source']), parseDate(j['date']))}: «$text»');
    case 'profile':
      final since = parseDate(j['since']);
      return Evidence(
        kind: EvidenceKind.profile,
        title: 'Su ficha',
        text: '${str(j['text']) ?? ''}${since == null ? '' : ' desde el ${_dayMonth(since)}'}',
      );
    case 'load_stall':
      final top = asJson(j['topSet']);
      final weeks = (j['weeks'] as num?)?.toInt() ?? 0;
      return Evidence(
        kind: EvidenceKind.stall,
        text: '$exercise: $weeks semanas con ${_kg(top['weightKg'] as num? ?? 0)} kg × ${top['reps'] ?? 0}, sin subir',
      );
    case 'easy_completion':
      return Evidence(
        kind: EvidenceKind.easy,
        text: 'Completó todas las series de ${exercise.toLowerCase()} al tope en ${j['sessions'] ?? 2} sesiones seguidas',
      );
    case 'adherence':
      return Evidence(
        kind: EvidenceKind.adherence,
        text: 'Entrenó ${j['done'] ?? 0} de ${j['planned'] ?? 0} sesiones en ${j['weeks'] ?? 2} semanas',
      );
    case 'weight_trend':
      final pct = (j['weeklyPct'] as num?)?.toDouble() ?? 0;
      final points = listOfJson(j['points']);
      final sign = pct > 0 ? '+' : '';
      return Evidence(
        kind: EvidenceKind.weight,
        text: 'Peso: $sign${pct.toStringAsFixed(1).replaceAll('.', ',')} % por semana',
        chips: [
          for (final p in points)
            if (parseDate(p['date']) case final d?) (label: '${_dayMonth(d)} · ${_kg(p['kg'] as num? ?? 0)} kg', ok: true),
        ],
      );
    case 'food_logs':
      return Evidence(
        kind: EvidenceKind.food,
        text: 'Registró ${j['loggedDays'] ?? 0} de ${j['days'] ?? 7} días · come ${j['avgKcal'] ?? 0} de ${j['targetKcal'] ?? 0} kcal',
      );
  }
  return null;
}

DraftRow? _rowFromJson(Object? raw, bool diet) {
  if (raw is! Map) return null;
  final j = asJson(raw);
  return diet ? dietItemFromJson(j) : routineRowFromJson(j);
}

Proposal proposalFromJson(Json j, {DateTime? now}) {
  final client = asJson(j['client']);
  final plan = asJson(j['plan']);
  final scope = asJson(plan['scope']);
  final diet = str(plan['kind']) == 'diet' || str(j['kind']) == 'diet_adjust';
  final changes = [
    for (final c in listOfJson(j['changes']))
      ProposalChange(
        op: str(c['op']) ?? 'replace',
        where: str(c['where']) ?? '',
        before: _rowFromJson(c['before'], diet),
        after: _rowFromJson(c['after'], diet),
      ),
  ];
  final applies = asJson(j['appliesTo']);
  final request = j['request'] is Map ? str(asJson(j['request'])['text']) : null;
  final name = str(client['name']) ?? '';
  final created = parseDate(j['createdAt']);
  final first = changes.isEmpty ? null : changes.first;
  String line(DraftRow? r) => r == null ? '—' : [r.name, if (r.amount.isNotEmpty) r.amount].join('\n');
  final more = changes.length - 1;
  return Proposal(
    id: str(j['id']) ?? '',
    kind: _kindLabels[str(j['kind'])] ?? 'Ajuste',
    clientId: str(client['id']) ?? '',
    clientName: name,
    clientInitials: initials(name),
    plan: str(plan['name']) ?? '',
    title: str(j['title']) ?? '',
    reason: str(j['reason']) ?? str(j['title']) ?? '',
    why: str(j['why']),
    before: first == null ? '' : (first.before == null ? 'Nada' : line(first.before)),
    after: first == null
        ? ''
        : (first.after == null ? 'Quitar' : line(first.after)) + (more > 0 ? '\ny $more cambio${more == 1 ? '' : 's'} más' : ''),
    age: created == null ? '' : agoText(created, now: now),
    evidence: [for (final e in listOfJson(j['evidence'])) ?evidenceFromJson(e)],
    changes: changes,
    scope: str(scope['dayName']),
    date: str(applies['kind']) == 'date' ? parseDate(applies['date']) : null,
    warnings: [for (final w in listOfJson(j['warnings'])) safetyFromJson(w)],
    clientNote: str(j['clientNote']),
    request: request,
    priority: switch (str(j['priority'])) {
      'risk' => ProposalPriority.risk,
      'client_waiting' => ProposalPriority.clientWaiting,
      _ => ProposalPriority.normal,
    },
    status: str(j['status']) ?? 'pending',
    diet: diet,
  );
}

/// Orden de lo que pide atención: lo más serio primero; una fila por cliente.
const _attentionOrder = [
  'pain_mentioned',
  'no_workout',
  'checkin_pending',
  'membership_expiring',
  'no_food_log',
  'profile_incomplete',
];

/// El Inicio desde `GET /api/ai/inbox`: lo que se arma (sin plan, check-in por revisar) va como
/// idea en el compositor; el resto, una fila por cliente con lo más serio y cuántas cosas más.
ProHome homeFromInbox(Json j, {bool routines = true, bool diets = true, DateTime? now}) {
  final ideas = <Idea>[];
  final byClient = <String, List<Json>>{};
  for (final a in listOfJson(j['attention'])) {
    final client = asJson(a['client']);
    final id = str(client['id']) ?? '';
    final name = str(client['name']) ?? '';
    final first = name.split(' ').first;
    final action = asJson(a['action']);
    switch (str(action['kind'])) {
      case 'create_routine' when routines:
        ideas.add(Idea(clientId: id, initials: initials(name), text: '$name no tiene rutina', action: 'Armar rutina', request: 'Rutina para $first'));
        continue;
      case 'create_diet' when diets:
        ideas.add(Idea(clientId: id, initials: initials(name), text: '$name necesita dieta', action: 'Armar dieta', request: 'Dieta para $first'));
        continue;
      case 'create_routine' || 'create_diet':
        continue;
      case 'review_checkin':
        ideas.add(Idea(clientId: id, initials: initials(name), text: '$first envió su check-in', action: 'Revisar', request: '', checkin: true, name: name));
        continue;
    }
    (byClient[id] ??= []).add(a);
  }
  final attention = <Attention>[];
  int rank(Json a) {
    final i = _attentionOrder.indexOf(str(a['kind']) ?? '');
    return i < 0 ? _attentionOrder.length : i;
  }

  for (final items in byClient.values) {
    items.sort((a, b) => rank(a).compareTo(rank(b)));
    final top = items.first;
    final client = asJson(top['client']);
    final kind = str(top['kind']);
    attention.add(Attention(
      clientId: str(client['id']) ?? '',
      name: str(client['name']) ?? '',
      since: '',
      reason: str(top['detail']) ?? '',
      urgent: kind == 'pain_mentioned' || kind == 'no_workout',
      more: items.length - 1,
    ));
  }
  attention.sort((a, b) => (b.urgent ? 1 : 0).compareTo(a.urgent ? 1 : 0));
  final proposals = asJson(j['proposals']);
  final summary = j['summary'] is Map ? str(asJson(j['summary'])['text']) : null;
  return ProHome(
    firstName: str(asJson(j['greeting'])['name']) ?? '',
    summary: summary,
    ideas: ideas.take(3).toList(),
    proposals: [for (final p in listOfJson(proposals['items'])) proposalFromJson(p, now: now)],
    proposalsTotal: (proposals['total'] as num?)?.toInt(),
    requests: [
      for (final h in listOfJson(j['hireRequests']))
        if (HireRequest.fromJson(h) case final r when r.pending)
          JoinRequest(
            id: r.id,
            name: r.fromName,
            initials: r.fromInitials,
            summary: [
              ...r.snapshot.facts.take(1),
              if (r.snapshot.risks.isNotEmpty) 'señal de riesgo',
              ?r.fromDistrict,
            ].join(' · '),
          ),
    ],
    attention: attention,
  );
}
