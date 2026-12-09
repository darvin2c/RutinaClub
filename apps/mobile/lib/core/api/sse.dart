import 'dart:async';
import 'dart:convert';

/// Un evento de `text/event-stream`.
class SseEvent {
  const SseEvent({required this.event, required this.data, this.id, this.retry});
  final String event;
  final String data;
  final String? id;
  final Duration? retry;

  @override
  String toString() => 'SseEvent($event, id: $id, data: $data)';
}

/// Convierte los bytes de una respuesta SSE en eventos (líneas `event:`, `data:`, `id:`,
/// `retry:`; los comentarios `:` como el latido se ignoran; una línea vacía cierra el evento).
Stream<SseEvent> parseSse(Stream<List<int>> bytes) async* {
  var event = 'message';
  final data = <String>[];
  String? id;
  Duration? retry;
  await for (final line in const LineSplitter().bind(utf8.decoder.bind(bytes))) {
    if (line.isEmpty) {
      if (data.isNotEmpty) yield SseEvent(event: event, data: data.join('\n'), id: id, retry: retry);
      event = 'message';
      data.clear();
      retry = null;
      continue;
    }
    if (line.startsWith(':')) continue;
    final i = line.indexOf(':');
    final field = i < 0 ? line : line.substring(0, i);
    var value = i < 0 ? '' : line.substring(i + 1);
    if (value.startsWith(' ')) value = value.substring(1);
    switch (field) {
      case 'event':
        event = value;
      case 'data':
        data.add(value);
      case 'id':
        id = value;
      case 'retry':
        final ms = int.tryParse(value);
        if (ms != null) retry = Duration(milliseconds: ms);
    }
  }
  if (data.isNotEmpty) yield SseEvent(event: event, data: data.join('\n'), id: id, retry: retry);
}
