import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api/api_client.dart';
import '../core/theme/app_theme.dart';
import '../state/services.dart';

extension BrandContext on BuildContext {
  BrandColors get brand => BrandColors.read(this);
  Grays get grays => brand.grays;

  void toast(String text) {
    ScaffoldMessenger.of(this)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }
}

/// Tarjeta de superficie con borde (los grises no siguen la marca).
class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.radius = 20, this.onTap});

  final Widget child;
  final EdgeInsets padding;
  final double radius;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius), side: BorderSide(color: g.border));
    return Material(
      color: g.card,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
    );
  }
}

class SectionTitle extends StatelessWidget {
  const SectionTitle(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 8, bottom: 8),
        child: Row(
          children: [
            Expanded(child: Text(text, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
            ?trailing,
          ],
        ),
      );
}

class Muted extends StatelessWidget {
  const Muted(this.text, {super.key, this.size = 13, this.align, this.maxLines});
  final String text;
  final double size;
  final TextAlign? align;
  final int? maxLines;

  @override
  Widget build(BuildContext context) => Text(
        text,
        textAlign: align,
        maxLines: maxLines,
        overflow: maxLines == null ? null : TextOverflow.ellipsis,
        style: TextStyle(fontSize: size, color: context.grays.mutedForeground),
      );
}

/// Carga, error con "Reintentar", o el contenido.
class AsyncBody<T> extends StatelessWidget {
  const AsyncBody({super.key, required this.value, required this.builder, this.onRetry, this.loading});

  final AsyncValue<T> value;
  final Widget Function(T data) builder;
  final VoidCallback? onRetry;

  /// Esqueleto con la forma real del contenido mientras carga.
  final Widget? loading;

  @override
  Widget build(BuildContext context) {
    final v = value;
    if (v.hasValue) return builder(v.requireValue);
    if (v.hasError) return ErrorBox(error: v.error!, onRetry: onRetry);
    return loading ?? const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()));
  }
}

class ErrorBox extends StatelessWidget {
  const ErrorBox({super.key, required this.error, this.onRetry});
  final Object error;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final e = ApiException.from(error);
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(e.offline ? Icons.wifi_off_rounded : Icons.error_outline_rounded, color: context.grays.mutedForeground, size: 32),
          const SizedBox(height: 8),
          Text(e.message, textAlign: TextAlign.center),
          if (onRetry != null) ...[
            const SizedBox(height: 12),
            OutlinedButton(onPressed: onRetry, child: const Text('Reintentar')),
          ],
        ],
      ),
    );
  }
}

class Notice extends StatelessWidget {
  const Notice({super.key, required this.text, this.icon = Icons.info_outline_rounded, this.kind = NoticeKind.warning});
  final String text;
  final IconData icon;
  final NoticeKind kind;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (kind) {
      NoticeKind.warning => (StatusColors.warningSoft, StatusColors.warning),
      NoticeKind.success => (StatusColors.successSoft, StatusColors.success),
      NoticeKind.danger => (StatusColors.dangerSoft, StatusColors.danger),
      NoticeKind.brand => (context.brand.soft, context.brand.softForeground),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(14)),
      child: Row(
        children: [
          Icon(icon, size: 18, color: fg),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: TextStyle(color: fg, fontSize: 13, fontWeight: FontWeight.w600))),
        ],
      ),
    );
  }
}

enum NoticeKind { warning, success, danger, brand }

/// Anillo de calorías: la marca sobre la pista gris.
class CalorieRing extends StatelessWidget {
  const CalorieRing({super.key, required this.value, required this.target, this.size = 92});
  final double value;
  final double? target;
  final double size;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final t = target ?? 0;
    final progress = t <= 0 ? 0.0 : (value / t).clamp(0.0, 1.0);
    return Semantics(
      label: t > 0 ? '${value.round()} de ${t.round()} kilocalorías' : '${value.round()} kilocalorías',
      child: SizedBox(
        width: size,
        height: size,
        child: CustomPaint(
          painter: _RingPainter(progress: progress, color: b.fill, track: b.grays.track),
          child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(_n(value), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                Muted(t > 0 ? 'de ${_n(t)}' : 'kcal', size: 11),
              ],
            ),
          ),
        ),
      ),
    );
  }

  static String _n(double v) {
    final s = v.round().toString();
    return s.length > 3 ? '${s.substring(0, s.length - 3)},${s.substring(s.length - 3)}' : s;
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter({required this.progress, required this.color, required this.track});
  final double progress;
  final Color color;
  final Color track;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 10.0;
    final rect = Rect.fromLTWH(stroke / 2, stroke / 2, size.width - stroke, size.height - stroke);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, 0, math.pi * 2, false, p..color = track);
    if (progress > 0) canvas.drawArc(rect, -math.pi / 2, math.pi * 2 * progress, false, p..color = color);
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.progress != progress || old.color != color || old.track != track;
}

class MacroBar extends StatelessWidget {
  const MacroBar({super.key, required this.label, required this.value, required this.target, this.strong = false});
  final String label;
  final double value;
  final double? target;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final t = target ?? 0;
    final progress = t <= 0 ? 0.0 : (value / t).clamp(0.0, 1.0);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Muted(label, size: 12)),
            Text(t > 0 ? '${value.round()} / ${t.round()} g' : '${value.round()} g',
                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
          ],
        ),
        const SizedBox(height: 4),
        ClipRRect(
          borderRadius: BorderRadius.circular(3),
          child: LinearProgressIndicator(
            value: progress,
            minHeight: 6,
            color: strong ? b.fill : b.fill.withValues(alpha: 0.6),
            backgroundColor: b.grays.track,
          ),
        ),
      ],
    );
  }
}

/// Imagen privada de la API (`/api/files/:key`): va con el token.
class ApiImage extends ConsumerWidget {
  const ApiImage(this.url, {super.key, this.fit = BoxFit.cover});
  final String url;
  final BoxFit fit;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final api = ref.watch(servicesProvider).api;
    return Image.network(
      api.resolve(url),
      headers: api.authHeaders,
      fit: fit,
      errorBuilder: (_, _, _) => ColoredBox(
        color: context.grays.muted,
        child: Center(child: Icon(Icons.broken_image_outlined, color: context.grays.mutedForeground)),
      ),
    );
  }
}

/// Opciones en fila (chips) con la seleccionada en el tinte de la marca.
class ChoiceRow<T> extends StatelessWidget {
  const ChoiceRow({super.key, required this.options, required this.selected, required this.label, required this.onSelect});
  final List<T> options;
  final T? selected;
  final String Function(T) label;
  final ValueChanged<T> onSelect;

  @override
  Widget build(BuildContext context) => Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final o in options)
            ChoiceChip(
              label: Text(label(o)),
              selected: o == selected,
              showCheckmark: false,
              onSelected: (_) => onSelect(o),
            ),
        ],
      );
}
