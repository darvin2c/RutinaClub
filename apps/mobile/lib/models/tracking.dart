import '../core/api/api_client.dart' show UploadImage;
import 'json.dart';
import 'org.dart';

const measurementNames = {
  'waistCm': 'Cintura',
  'hipCm': 'Cadera',
  'chestCm': 'Pecho',
  'armCm': 'Brazo',
  'thighCm': 'Muslo',
};

class CheckinReview {
  const CheckinReview({required this.comment, required this.byName, this.at});
  final String comment;
  final String byName;
  final DateTime? at;
}

class Checkin {
  const Checkin({
    required this.id,
    required this.date,
    this.weightKg,
    this.bodyFatPct,
    this.measurements = const {},
    this.photoUrls = const [],
    this.note,
    this.review,
  });

  factory Checkin.fromJson(Json j) {
    final r = j['review'];
    return Checkin(
      id: str(j['id']) ?? '',
      date: str(j['date']) ?? '',
      weightKg: toDouble(j['weightKg']),
      bodyFatPct: toDouble(j['bodyFatPct']),
      measurements: asJson(j['measurements']).map((k, v) => MapEntry(k, toDoubleOr(v))),
      photoUrls: strings(j['photoUrls']),
      note: str(j['note']),
      review: r is Map
          ? CheckinReview(
              comment: str(r['comment']) ?? '',
              byName: str(asJson(r['by'])['name']) ?? '',
              at: parseDate(r['at']),
            )
          : null,
    );
  }

  final String id;
  final String date;
  final double? weightKg;
  final double? bodyFatPct;
  final Map<String, double> measurements;
  final List<String> photoUrls;
  final String? note;
  final CheckinReview? review;
}

class CheckinInput {
  const CheckinInput({required this.date, this.weightKg, this.bodyFatPct, this.measurements = const {}, this.note});
  final String date;
  final double? weightKg;
  final double? bodyFatPct;
  final Map<String, double> measurements;
  final String? note;

  Json toJson() => {
        'date': date,
        if (weightKg != null) 'weightKg': weightKg,
        if (bodyFatPct != null) 'bodyFatPct': bodyFatPct,
        if (measurements.isNotEmpty) 'measurements': measurements,
        if (note != null && note!.trim().isNotEmpty) 'note': note!.trim(),
      };
}

class WeightPoint {
  const WeightPoint({required this.date, required this.kg});
  final String date;
  final double kg;
}

class RecordRow {
  const RecordRow({required this.exerciseId, required this.exerciseName, required this.weightKg, required this.reps, required this.date});
  final String exerciseId;
  final String exerciseName;
  final double weightKg;
  final int reps;
  final String date;
}

class ProgressPhoto {
  const ProgressPhoto({required this.date, required this.url, required this.checkinId});
  final String date;
  final String url;
  final String checkinId;
}

class Progress {
  const Progress({
    this.weight = const [],
    this.measurements = const [],
    this.records = const [],
    this.photos = const [],
  });

  factory Progress.fromJson(Json j) => Progress(
        weight: listOf(j['weight'], (w) => WeightPoint(date: str(w['date']) ?? '', kg: toDoubleOr(w['kg']))),
        measurements: listOf(j['measurements'], (m) {
          final values = <String, double>{};
          m.forEach((k, v) {
            if (k != 'date' && v is num) values[k] = v.toDouble();
          });
          return (date: str(m['date']) ?? '', values: values);
        }),
        records: listOf(j['records'], (r) {
          final ex = asJson(r['exercise']);
          return RecordRow(
            exerciseId: str(ex['id']) ?? '',
            exerciseName: str(ex['name']) ?? '',
            weightKg: toDoubleOr(r['weightKg']),
            reps: toInt(r['reps']) ?? 0,
            date: str(r['date']) ?? '',
          );
        }),
        photos: listOf(
          j['photos'],
          (p) => ProgressPhoto(date: str(p['date']) ?? '', url: str(p['url']) ?? '', checkinId: str(p['checkinId']) ?? ''),
        ),
      );

  final List<WeightPoint> weight;
  final List<({String date, Map<String, double> values})> measurements;
  final List<RecordRow> records;
  final List<ProgressPhoto> photos;
}

/// Quien leyó un mensaje (aparte del autor), con su foto si tiene.
typedef Reader = ({String id, String name, String? image});

class Message {
  const Message({
    required this.id,
    required this.authorId,
    required this.authorName,
    required this.authorRole,
    required this.body,
    required this.createdAt,
    this.authorImage,
    this.photoUrls = const [],
    this.readBy = const [],
    this.pending = false,
    this.failed = false,
    this.localPhotos = const [],
  });

  factory Message.fromJson(Json j) {
    final a = asJson(j['author']);
    return Message(
      id: str(j['id']) ?? '',
      authorId: str(a['id']) ?? '',
      authorName: str(a['name']) ?? '',
      authorRole: roleOf(a['role']),
      authorImage: str(a['image']),
      body: str(j['body']) ?? '',
      createdAt: str(j['createdAt']) ?? '',
      photoUrls: [for (final u in (j['photoUrls'] as List? ?? const [])) '$u'],
      readBy: [
        for (final r in (j['readBy'] as List? ?? const []))
          (id: str(asJson(r)['id']) ?? '', name: str(asJson(r)['name']) ?? '', image: str(asJson(r)['image'])),
      ],
    );
  }

  final String id;
  final String authorId;
  final String authorName;
  final Role authorRole;

  /// Foto de perfil de quien escribió (`/api/avatars/…`); sin ella, sus iniciales.
  final String? authorImage;

  /// Puede venir vacío si solo hay fotos.
  final String body;
  final String createdAt;
  final List<String> photoUrls;

  /// Quienes, aparte del autor, ya lo leyeron.
  final List<Reader> readBy;

  /// Solo en el teléfono: enviándose o con error (con sus fotos aún sin subir).
  final bool pending;
  final bool failed;
  final List<UploadImage> localPhotos;

  DateTime? get at => DateTime.tryParse(createdAt)?.toLocal();

  Message copyWith({bool? pending, bool? failed, List<Reader>? readBy}) => Message(
    id: id,
    authorId: authorId,
    authorName: authorName,
    authorRole: authorRole,
    authorImage: authorImage,
    body: body,
    createdAt: createdAt,
    photoUrls: photoUrls,
    readBy: readBy ?? this.readBy,
    pending: pending ?? this.pending,
    failed: failed ?? this.failed,
    localPhotos: localPhotos,
  );
}

/// Alguien leyó el hilo hasta [lastReadAt].
class ThreadRead {
  const ThreadRead({required this.personId, required this.personName, required this.lastReadAt, this.personImage});

  factory ThreadRead.fromJson(Json j) {
    final p = asJson(j['person']);
    return ThreadRead(
      personId: str(p['id']) ?? '',
      personName: str(p['name']) ?? '',
      personImage: str(p['image']),
      lastReadAt: str(j['lastReadAt']) ?? '',
    );
  }

  final String personId;
  final String personName;
  final String? personImage;
  final String lastReadAt;
}
