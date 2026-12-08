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

class Message {
  const Message({
    required this.id,
    required this.authorId,
    required this.authorName,
    required this.authorRole,
    required this.body,
    required this.createdAt,
    this.pending = false,
  });

  factory Message.fromJson(Json j) {
    final a = asJson(j['author']);
    return Message(
      id: str(j['id']) ?? '',
      authorId: str(a['id']) ?? '',
      authorName: str(a['name']) ?? '',
      authorRole: roleOf(a['role']),
      body: str(j['body']) ?? '',
      createdAt: str(j['createdAt']) ?? '',
    );
  }

  final String id;
  final String authorId;
  final String authorName;
  final Role authorRole;
  final String body;
  final String createdAt;
  final bool pending;
}
