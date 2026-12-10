import 'dart:convert';
import 'dart:typed_data';

import 'package:easygym/core/api/sse.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('SSE: bytes de dio (Uint8List) cortados a mitad de línea, comentarios y varios data', () async {
    const raw = 'event: ready\ndata: {"clientId":"c1"}\nretry: 3000\n\n'
        ': latido\n\n'
        'event: message\nid: m1\ndata: {"a":1}\n\n'
        'data: uno\ndata: dos\n\n';
    final bytes = utf8.encode(raw);
    // Trozos de 7 bytes, del mismo tipo que entrega dio.
    final chunks = [for (var i = 0; i < bytes.length; i += 7) Uint8List.fromList(bytes.sublist(i, (i + 7).clamp(0, bytes.length)))];
    final events = await parseSse(Stream<Uint8List>.fromIterable(chunks)).toList();
    expect(events.map((e) => e.event), ['ready', 'message', 'message']);
    expect(events[0].retry, const Duration(seconds: 3));
    expect(events[1].id, 'm1');
    expect(events[1].data, '{"a":1}');
    expect(events[2].data, 'uno\ndos');
  });

  test('SSE: acentos partidos entre trozos', () async {
    final bytes = utf8.encode('event: message\ndata: {"body":"¿Cómo te fue?"}\n\n');
    final chunks = [for (final b in bytes) Uint8List.fromList([b])];
    final events = await parseSse(Stream<Uint8List>.fromIterable(chunks)).toList();
    expect(jsonDecode(events.single.data)['body'], '¿Cómo te fue?');
  });
}
