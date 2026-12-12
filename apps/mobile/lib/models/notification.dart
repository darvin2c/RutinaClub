import 'json.dart';

/// Un aviso de la bandeja (`AppNotification` en docs/API.md).
class AppNotification {
  const AppNotification({
    required this.id,
    required this.kind,
    required this.title,
    required this.body,
    required this.createdAt,
    this.data = const {},
    this.orgId,
    this.orgName,
    this.readAt,
    this.person,
  });

  factory AppNotification.fromJson(Json j) {
    final org = j['org'] is Map ? asJson(j['org']) : null;
    final p = j['person'] is Map ? asJson(j['person']) : null;
    return AppNotification(
      id: str(j['id']) ?? '',
      kind: str(j['kind']) ?? '',
      title: str(j['title']) ?? '',
      body: str(j['body']) ?? '',
      data: {for (final e in asJson(j['data']).entries) e.key: '${e.value}'},
      orgId: str(org?['id']),
      orgName: str(org?['name']),
      createdAt: (parseDate(j['createdAt']) ?? DateTime.now()).toLocal(),
      readAt: parseDate(j['readAt'])?.toLocal(),
      person: p == null ? null : (id: str(p['id']) ?? '', name: str(p['name']) ?? '', image: str(p['image'])),
    );
  }

  final String id;
  final String kind;
  final String title;
  final String body;
  final Map<String, String> data;
  final String? orgId;
  final String? orgName;
  final DateTime createdAt;
  final DateTime? readAt;

  /// De quién trata (quien escribió, el cliente del check-in…): su cara en el aviso.
  final ({String id, String name, String? image})? person;

  bool get unread => readAt == null;

  AppNotification read([DateTime? at]) => AppNotification(
        id: id,
        kind: kind,
        title: title,
        body: body,
        data: data,
        orgId: orgId,
        orgName: orgName,
        createdAt: createdAt,
        readAt: readAt ?? at ?? DateTime.now(),
        person: person,
      );

  /// Adónde lleva al tocarlo (null: se queda en la bandeja).
  String? get route => routeForNotification(kind, data: data);
}

/// La pantalla que abre cada tipo de aviso, tanto desde la bandeja como desde el push. Con [pro],
/// lo de una solicitud del catálogo se abre del lado del profesional.
String? routeForNotification(String kind, {Map<String, String> data = const {}, bool pro = false}) => switch (kind) {
      // Un mensaje del hilo corto de una solicitud, no del chat.
      'message' when data['hireRequestId'] != null =>
        pro ? '/pro/solicitud/${data['hireRequestId']}' : '/solicitud/${data['hireRequestId']}',
      'message' => '/mensajes',
      'hire_request' => data['hireRequestId'] == null ? '/pro/solicitudes' : '/pro/solicitud/${data['hireRequestId']}',
      'hire_decided' => data['hireRequestId'] == null ? '/hoy' : '/solicitud/${data['hireRequestId']}',
      'review_received' => '/pro/perfil-publico',
      // Una señal de alarma o un «sí» nuevo en su salud: a la ficha del cliente.
      'risk_flag' when data['clientId'] != null => '/pro/cliente/${data['clientId']}',
      'plan_auto_adjusted' => '/hoy',
      'checkin_reminder' => '/progreso/checkin',
      'checkin_reviewed' => '/progreso',
      'routine_assigned' || 'routine_changed' || 'workout_reminder' => '/entreno',
      'diet_assigned' || 'diet_changed' || 'meal_reminder' => '/comer',
      _ => null,
    };

class NotificationPage {
  const NotificationPage({required this.items, required this.unreadCount, this.nextCursor});

  factory NotificationPage.fromJson(Json j) => NotificationPage(
        items: listOf(j['items'], AppNotification.fromJson),
        unreadCount: toInt(j['unreadCount']) ?? 0,
        nextCursor: str(j['nextCursor']),
      );

  final List<AppNotification> items;
  final int unreadCount;
  final String? nextCursor;
}

/// Un recordatorio diario a una hora (`HH:MM` en la zona de la organización).
class Reminder {
  const Reminder({required this.enabled, required this.time, this.weekday});

  factory Reminder.fromJson(Json j, String fallback) => Reminder(
        enabled: j['enabled'] != false,
        time: str(j['time']) ?? fallback,
        weekday: toInt(j['weekday']),
      );

  final bool enabled;
  final String time;

  /// Solo el check-in semanal: 1 = lunes … 7 = domingo.
  final int? weekday;

  Reminder copyWith({bool? enabled, String? time, int? weekday}) =>
      Reminder(enabled: enabled ?? this.enabled, time: time ?? this.time, weekday: weekday ?? this.weekday);

  Json toJson() => {'enabled': enabled, 'time': time, 'weekday': ?weekday};

  @override
  bool operator ==(Object other) =>
      other is Reminder && other.enabled == enabled && other.time == time && other.weekday == weekday;

  @override
  int get hashCode => Object.hash(enabled, time, weekday);
}

/// Qué avisos quiere recibir la persona (`NotificationPrefs`).
class NotificationPrefs {
  const NotificationPrefs({
    this.push = true,
    this.messages = true,
    this.checkins = true,
    this.plan = true,
    this.membership = true,
    this.workoutReminder = const Reminder(enabled: true, time: '18:00'),
    this.mealReminder = const Reminder(enabled: true, time: '20:30'),
    this.weeklyCheckin = const Reminder(enabled: true, time: '09:00', weekday: 1),
  });

  factory NotificationPrefs.fromJson(Json j) => NotificationPrefs(
        push: j['push'] != false,
        messages: j['messages'] != false,
        checkins: j['checkins'] != false,
        plan: j['plan'] != false,
        membership: j['membership'] != false,
        workoutReminder: Reminder.fromJson(asJson(j['workoutReminder']), '18:00'),
        mealReminder: Reminder.fromJson(asJson(j['mealReminder']), '20:30'),
        weeklyCheckin: Reminder.fromJson({'weekday': 1, ...asJson(j['weeklyCheckin'])}, '09:00'),
      );

  final bool push;
  final bool messages;
  final bool checkins;
  final bool plan;
  final bool membership;
  final Reminder workoutReminder;
  final Reminder mealReminder;
  final Reminder weeklyCheckin;

  NotificationPrefs copyWith({
    bool? push,
    bool? messages,
    bool? checkins,
    bool? plan,
    bool? membership,
    Reminder? workoutReminder,
    Reminder? mealReminder,
    Reminder? weeklyCheckin,
  }) =>
      NotificationPrefs(
        push: push ?? this.push,
        messages: messages ?? this.messages,
        checkins: checkins ?? this.checkins,
        plan: plan ?? this.plan,
        membership: membership ?? this.membership,
        workoutReminder: workoutReminder ?? this.workoutReminder,
        mealReminder: mealReminder ?? this.mealReminder,
        weeklyCheckin: weeklyCheckin ?? this.weeklyCheckin,
      );

  Json toJson() => {
        'push': push,
        'messages': messages,
        'checkins': checkins,
        'plan': plan,
        'membership': membership,
        'workoutReminder': {'enabled': workoutReminder.enabled, 'time': workoutReminder.time},
        'mealReminder': {'enabled': mealReminder.enabled, 'time': mealReminder.time},
        'weeklyCheckin': weeklyCheckin.toJson(),
      };
}
