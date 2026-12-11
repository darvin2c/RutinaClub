import 'json.dart';
import 'profile.dart';

enum Role { owner, admin, trainer, nutritionist, client }

Role roleOf(Object? v) => Role.values.firstWhere((r) => r.name == v, orElse: () => Role.client);

class Person {
  const Person({required this.id, required this.name, required this.email, this.phone, this.image, this.emailVerified});

  factory Person.fromJson(Json j) => Person(
        id: str(j['id']) ?? '',
        name: str(j['name']) ?? '',
        email: str(j['email']) ?? '',
        phone: str(j['phone']),
        image: str(j['image']),
        emailVerified: j['emailVerified'] is bool ? j['emailVerified'] as bool : null,
      );

  final String id;
  final String name;
  final String email;
  final String? phone;
  final String? image;

  /// Solo viene en `GET /api/me`; null si no se sabe.
  final bool? emailVerified;

  Json toJson() => {
        'id': id,
        'name': name,
        'email': email,
        'phone': phone,
        'image': image,
        'emailVerified': ?emailVerified,
      };

  String get firstName => name.trim().split(RegExp(r'\s+')).first;
}

class Brand {
  const Brand({required this.color, required this.appTheme, this.logoUrl, this.platform = false});

  factory Brand.fromJson(Json j) => Brand(
        color: str(j['color']) ?? defaultColor,
        appTheme: j['appTheme'] == 'dark' ? 'dark' : 'light',
        logoUrl: str(j['logoUrl']),
      );

  /// El color de fábrica de un gym que no eligió el suyo: el naranja de Rutina Club (`DEFAULT_BRAND_COLOR` en TS).
  static const defaultColor = '#ff5a1f';
  static const fallback = Brand(color: defaultColor, appTheme: 'light');

  /// La marca de la plataforma (Check, docs/MARCA.md): donde habla Rutina Club y no un gym
  /// (carga, entrada, sin gym). Sigue el modo claro u oscuro del teléfono.
  static const rutinaClub = Brand(color: defaultColor, appTheme: 'light', platform: true);
  static const rutinaClubDark = Brand(color: '#ff6a33', appTheme: 'dark', platform: true);

  final String color;
  final String appTheme;
  final String? logoUrl;

  /// Es Rutina Club, no un gym: colores y tipografía de la marca de la plataforma.
  final bool platform;
  bool get dark => appTheme == 'dark';

  Json toJson() => {'color': color, 'appTheme': appTheme, 'logoUrl': logoUrl};
}

class Org {
  const Org({
    required this.id,
    required this.name,
    required this.kind,
    required this.timezone,
    required this.dailyPhotoLimit,
    required this.brand,
  });

  factory Org.fromJson(Json j) => Org(
        id: str(j['id']) ?? '',
        name: str(j['name']) ?? '',
        kind: str(j['kind']) ?? 'gym',
        timezone: str(j['timezone']) ?? 'America/Lima',
        dailyPhotoLimit: toInt(j['dailyPhotoLimit']) ?? 6,
        brand: Brand.fromJson(asJson(j['brand'])),
      );

  final String id;
  final String name;
  final String kind;
  final String timezone;
  final int dailyPhotoLimit;
  final Brand brand;

  String get initials {
    final words = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    if (words.isEmpty) return 'G';
    if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
    return words[0].substring(0, words[0].length < 2 ? words[0].length : 2).toUpperCase();
  }

  Json toJson() => {
        'id': id,
        'name': name,
        'kind': kind,
        'timezone': timezone,
        'dailyPhotoLimit': dailyPhotoLimit,
        'brand': brand.toJson(),
      };
}

class Membership {
  const Membership({required this.org, required this.role, this.clientStatus, this.disciplines = const []});

  factory Membership.fromJson(Json j) => Membership(
        org: Org.fromJson(asJson(j['org'])),
        role: roleOf(j['role']),
        clientStatus: str(j['clientStatus']),
        disciplines: strings(j['disciplines']),
      );

  final Org org;
  final Role role;
  final String? clientStatus;

  /// `training` y/o `nutrition`: qué arma en ese espacio (solo el equipo).
  final List<String> disciplines;
  bool get isClient => role == Role.client;

  /// Dueño, administrador, entrenador o nutricionista: trabaja con clientes.
  bool get isStaff => !isClient;
  bool get inactive => clientStatus == 'inactive';

  Json toJson() => {'org': org.toJson(), 'role': role.name, 'clientStatus': clientStatus, 'disciplines': disciplines};
}

class Me {
  const Me({
    required this.user,
    required this.memberships,
    this.profileComplete = 0,
    this.clearance,
    this.pendingProfileQuestions = false,
  });

  factory Me.fromJson(Json j) => Me(
        user: Person.fromJson(asJson(j['user'])),
        memberships: listOf(j['memberships'], Membership.fromJson),
        profileComplete: toInt(j['profileComplete']) ?? 0,
        clearance: j['clearance'] is Map ? Clearance.fromJson(asJson(j['clearance'])) : null,
        pendingProfileQuestions: j['pendingProfileQuestions'] == true,
      );

  final Person user;
  final List<Membership> memberships;

  /// 0..100: cuánto de su ficha está respondido.
  final int profileComplete;

  /// El filtro de salud (solo quien entrena por su cuenta).
  final Clearance? clearance;

  /// Le faltan preguntas de su ficha: la app se las ofrece.
  final bool pendingProfileQuestions;

  Me copyWith({Person? user}) => Me(
        user: user ?? this.user,
        memberships: memberships,
        profileComplete: profileComplete,
        clearance: clearance,
        pendingProfileQuestions: pendingProfileQuestions,
      );

  /// Donde es cliente (la app del cliente solo pide datos a estas).
  List<Membership> get clientMemberships => memberships.where((m) => m.isClient).toList();

  Json toJson() => {
        'user': user.toJson(),
        'memberships': memberships.map((m) => m.toJson()).toList(),
        'profileComplete': profileComplete,
        'clearance': clearance?.toJson(),
        'pendingProfileQuestions': pendingProfileQuestions,
      };
}

class StaffRef {
  const StaffRef({required this.id, required this.name, this.phone});

  factory StaffRef.fromJson(Json j) =>
      StaffRef(id: str(j['id']) ?? '', name: str(j['name']) ?? '', phone: str(j['phone']));

  final String id;
  final String name;
  final String? phone;
}

/// Lo que la app usa de `ClientDetail`: su equipo (con teléfono para WhatsApp).
class ClientTeam {
  const ClientTeam({this.trainer, this.nutritionist});

  factory ClientTeam.fromJson(Json j) => ClientTeam(
        trainer: j['trainer'] is Map ? StaffRef.fromJson(asJson(j['trainer'])) : null,
        nutritionist: j['nutritionist'] is Map ? StaffRef.fromJson(asJson(j['nutritionist'])) : null,
      );

  final StaffRef? trainer;
  final StaffRef? nutritionist;

  List<StaffRef> get withPhone =>
      [trainer, nutritionist].whereType<StaffRef>().where((s) => (s.phone ?? '').isNotEmpty).toList();
}

class PublicInvitation {
  const PublicInvitation({
    required this.id,
    required this.email,
    required this.role,
    required this.status,
    required this.expiresAt,
    required this.orgName,
    required this.brand,
    this.orgKind = 'gym',
    this.inviterName,
    this.inviterImage,
    this.name,
  });

  factory PublicInvitation.fromJson(Json j) {
    final org = asJson(j['org']);
    final by = j['invitedBy'] is Map ? asJson(j['invitedBy']) : null;
    return PublicInvitation(
      id: str(j['id']) ?? '',
      email: str(j['email']) ?? '',
      role: roleOf(j['role']),
      status: str(j['status']) ?? 'pending',
      expiresAt: parseDate(j['expiresAt']),
      orgName: str(org['name']) ?? '',
      orgKind: str(org['kind']) ?? 'gym',
      brand: Brand.fromJson(asJson(org['brand'])),
      inviterName: by == null ? null : str(by['name']),
      inviterImage: by == null ? null : str(by['image']),
      name: str(j['name']),
    );
  }

  /// El nombre que puso quien invita (invitaciones por enlace).
  final String? name;

  /// Por enlace (WhatsApp): no lleva correo; entra la primera cuenta que la acepta.
  bool get isLink => email.isEmpty;

  final String id;
  final String email;
  final Role role;
  final String status;
  final DateTime? expiresAt;
  final String orgName;
  final String orgKind;
  final Brand brand;

  /// Quién invita (solo mientras está pendiente); la foto es una URL pública de corta vida.
  final String? inviterName;
  final String? inviterImage;

  /// La organización que invita, para mostrarla con su avatar y su marca.
  Org get org => Org(id: '', name: orgName, kind: orgKind, timezone: 'America/Lima', dailyPhotoLimit: 0, brand: brand);
}
