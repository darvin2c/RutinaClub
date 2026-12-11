import 'dart:async';

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../pro/repository.dart';
import '../common.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';

/// La cabecera de las pantallas del profesional: atrás, título y una línea de estado.
class ProAppBar extends StatelessWidget implements PreferredSizeWidget {
  const ProAppBar({super.key, required this.title, this.subtitle});
  final String title;
  final String? subtitle;

  @override
  Size get preferredSize => const Size.fromHeight(68);

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return AppBar(
      toolbarHeight: 68,
      backgroundColor: g.card,
      surfaceTintColor: Colors.transparent,
      shape: Border(bottom: BorderSide(color: g.border.withValues(alpha: 0.7))),
      leading: IconButton(
        key: const Key('pro-back'),
        tooltip: 'Atrás',
        icon: const Icon(Icons.arrow_back_rounded),
        onPressed: () => context.canPop() ? context.pop() : context.go('/pro'),
      ),
      titleSpacing: 0,
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
          if (subtitle != null)
            AnimatedSwitcher(
              duration: const Duration(milliseconds: 220),
              child: Muted(subtitle!, key: ValueKey(subtitle), size: 13.5, maxLines: 1),
            ),
        ],
      ),
    );
  }
}

/// Título de sección en mayúsculas con un dato a la derecha ("POR APROBAR · 1 de 3").
class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key, this.trailing});
  final String text;
  final String? trailing;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(4, 26, 4, 10),
    child: Semantics(header: true, child: Eyebrow(text, trailing: trailing)),
  );
}

/// Dicta un pedido: abre la hoja de escucha y devuelve lo dicho (o `null` si se cancela).
Future<String?> dictate(BuildContext context, Dictation dictation) => showModalBottomSheet<String>(
  context: context,
  showDragHandle: true,
  backgroundColor: context.grays.card,
  builder: (_) => _DictationSheet(dictation),
);

class _DictationSheet extends StatefulWidget {
  const _DictationSheet(this.dictation);
  final Dictation dictation;

  @override
  State<_DictationSheet> createState() => _DictationSheetState();
}

class _DictationSheetState extends State<_DictationSheet> {
  String _text = '';
  bool _done = false;
  StreamSubscription<String>? _sub;

  @override
  void initState() {
    super.initState();
    _sub = widget.dictation.listen().listen(
      (t) => setState(() => _text = t),
      onDone: () => setState(() => _done = true),
    );
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  String get _sentence => _text.isEmpty ? '' : '${_text[0].toUpperCase()}${_text.substring(1)}';

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 18),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(color: _done ? b.grays.secondary : b.fill, shape: BoxShape.circle),
                  child: Icon(Icons.mic_rounded, color: _done ? b.grays.foreground : b.fillForeground),
                ),
                const SizedBox(width: 12),
                Text(_done ? 'Listo' : 'Te escucho…', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              ],
            ),
            const SizedBox(height: 16),
            ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 72),
              child: StreamingText(_sentence, streaming: !_done),
            ),
            const SizedBox(height: 16),
            BrandButton(
              key: const Key('dictation-use'),
              label: 'Usar lo dicho',
              onTap: _text.isEmpty ? null : () => Navigator.of(context).pop(_sentence),
            ),
          ],
        ),
      ),
    );
  }
}
