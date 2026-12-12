import 'dart:async';

import 'package:speech_to_text/speech_recognition_error.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../pro/repository.dart';

/// El dictado del teléfono (SpeechRecognizer en Android), en español.
class DeviceDictation implements Dictation {
  DeviceDictation([SpeechToText? speech]) : _speech = speech ?? SpeechToText();
  final SpeechToText _speech;

  /// La escucha en curso: el plugin avisa errores y estados por listeners que fija una sola vez.
  StreamController<String>? _out;
  var _heard = '';
  String? _locale;

  @override
  Stream<String> listen() {
    late final StreamController<String> out;
    out = StreamController<String>(
      onListen: () => unawaited(_start(out)),
      onCancel: () async {
        if (_out == out) _out = null;
        if (_speech.isListening) await _speech.cancel();
      },
    );
    return out.stream;
  }

  Future<void> _start(StreamController<String> out) async {
    _out = out;
    _heard = '';
    try {
      final ok = await _speech.initialize(onError: _onError, onStatus: _onStatus);
      if (_out != out) return;
      if (!ok) {
        final allowed = await _speech.hasPermission;
        return _fail(allowed ? DictationProblem.unavailable : DictationProblem.permission);
      }
      _locale ??= await _spanish();
      if (_out != out) return;
      await _speech.listen(
        onResult: (r) {
          if (_out != out) return;
          _heard = r.recognizedWords;
          if (_heard.isNotEmpty) out.add(_heard);
          if (r.finalResult) _finish();
        },
        listenOptions: SpeechListenOptions(
          partialResults: true,
          listenMode: ListenMode.dictation,
          cancelOnError: true,
          // Un pedido largo con pausas para pensar ("3 días… empieza de cero…").
          pauseFor: const Duration(seconds: 4),
          listenFor: const Duration(seconds: 90),
          localeId: _locale,
        ),
      );
    } catch (_) {
      _fail(DictationProblem.other);
    }
  }

  /// es-PE si el teléfono lo tiene; si no, cualquier español; si no, el idioma del teléfono.
  Future<String?> _spanish() async {
    final ids = [for (final l in await _speech.locales()) l.localeId.replaceAll('-', '_')];
    for (final want in ['es_PE', 'es_419', 'es_US', 'es_MX', 'es_ES']) {
      if (ids.contains(want)) return want;
    }
    return ids.where((id) => id.startsWith('es')).firstOrNull;
  }

  void _onError(SpeechRecognitionError e) => _fail(problemFor(e.errorMsg));

  void _onStatus(String status) {
    if (status == SpeechToText.doneStatus) _finish();
  }

  /// Terminó de escuchar: con palabras, cierra; sin nada, "no te escuché".
  void _finish() {
    final out = _out;
    if (out == null) return;
    if (_heard.isEmpty) return _fail(DictationProblem.noSpeech);
    _out = null;
    unawaited(out.close());
  }

  void _fail(DictationProblem problem) {
    final out = _out;
    if (out == null) return;
    _out = null;
    out.addError(DictationException(problem));
    unawaited(out.close());
  }
}

/// Los códigos de SpeechRecognizer (`error_*`) a lo que la hoja sabe explicar.
DictationProblem problemFor(String code) => switch (code) {
  'error_permission' || 'error_insufficient_permissions' => DictationProblem.permission,
  'error_no_match' || 'error_speech_timeout' => DictationProblem.noSpeech,
  'error_network' || 'error_network_timeout' || 'error_server' || 'error_server_disconnected' => DictationProblem.network,
  'error_language_not_supported' || 'error_language_unavailable' || 'error_recognizer_busy' => DictationProblem.unavailable,
  _ => DictationProblem.other,
};
