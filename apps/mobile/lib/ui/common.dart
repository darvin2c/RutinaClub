import 'dart:async';
import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api/api_client.dart';
import '../core/format.dart';
import '../core/theme/app_theme.dart';
import '../state/services.dart';
import 'fx/brand_fx.dart';
import 'fx/kit.dart';
import 'fx/motion.dart';

extension BrandContext on BuildContext {
  BrandColors get brand => BrandColors.read(this);
  Grays get grays => brand.grays;

  /// Aviso breve: píldora de vidrio que baja desde arriba con resorte (ver [showToast]).
  void toast(String text, {bool error = false}) => showToast(this, text, error: error);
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
/// Esqueleto mientras carga; al llegar los datos, fundido cruzado hacia el contenido ya armado
/// (sin su cascada): antes el esqueleto se iba en seco y el contenido entraba desde cero, y en
/// medio quedaba un cuadro vacío. Si los datos ya estaban, no hay fundido y la cascada es la de
/// siempre.
class AsyncBody<T> extends StatefulWidget {
  const AsyncBody({super.key, required this.value, required this.builder, this.onRetry, this.loading});

  final AsyncValue<T> value;
  final Widget Function(T data) builder;
  final VoidCallback? onRetry;

  /// Esqueleto con la forma real del contenido mientras carga.
  final Widget? loading;

  @override
  State<AsyncBody<T>> createState() => _AsyncBodyState<T>();
}

class _AsyncBodyState<T> extends State<AsyncBody<T>> {
  static const _fade = Duration(milliseconds: 260);

  bool _wasLoading = false;

  /// Mientras dura el fundido, lo que nace no hace cascada (ver [RouteEntering]).
  bool _crossing = false;
  Timer? _crossEnd;

  @override
  void dispose() {
    _crossEnd?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final v = widget.value;
    final Widget child;
    if (v.hasValue) {
      if (_wasLoading) {
        _wasLoading = false;
        _crossing = true;
        _crossEnd?.cancel();
        _crossEnd = Timer(_fade, () {
          if (mounted) setState(() => _crossing = false);
        });
      }
      final content = widget.builder(v.requireValue);
      child = KeyedSubtree(
        key: const ValueKey('data'),
        // Solo durante el fundido: fuera de él manda la pantalla (si está entrando, tampoco hay
        // cascada). El árbol no cambia de forma al terminar: [RouteEntering] no avisa a nadie.
        child: RouteEntering(entering: _crossing || RouteEntering.of(context), child: content),
      );
    } else if (v.hasError) {
      child = KeyedSubtree(key: const ValueKey('error'), child: ErrorBox(error: v.error!, onRetry: widget.onRetry));
    } else {
      _wasLoading = true;
      child = KeyedSubtree(
        key: const ValueKey('loading'),
        child: widget.loading ?? const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())),
      );
    }
    return AnimatedSwitcher(
      duration: _fade,
      switchInCurve: Curves.easeOut,
      switchOutCurve: Curves.easeIn,
      layoutBuilder: (current, previous) => Stack(
        alignment: Alignment.topCenter,
        children: [...previous, ?current],
      ),
      child: child,
    );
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
      NoticeKind.warning => (context.brand.warningSoft, context.brand.warning),
      NoticeKind.success => (context.brand.successSoft, context.brand.success),
      NoticeKind.danger => (context.brand.dangerSoft, context.brand.danger),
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
  const CalorieRing({super.key, required this.value, required this.target, this.size = 92, this.caption, this.figure});
  final double value;
  final double? target;
  final double size;

  /// Lo que va bajo la cifra (por omisión, "de <meta>" o "kcal").
  final String? caption;

  /// La cifra tal cual se escribe al lado (p. ej. "1565", como en el título del plan).
  final String? figure;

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
                Text(figure ?? _n(value), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                Muted(caption ?? (t > 0 ? 'de ${_n(t)}' : 'kcal'), size: 11),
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

/// La foto de la persona en un círculo; sin foto (o si no carga), sus iniciales sobre el degradado
/// de la marca. La foto aparece con un fundido cuando termina de cargar.
class PersonAvatar extends ConsumerWidget {
  const PersonAvatar({super.key, required this.name, this.image, this.size = 40, this.ring});
  final String name;
  final String? image;
  final double size;

  /// Aro del color del fondo: separa caras que se enciman (la cabecera de Mensajes).
  final Color? ring;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final face = _face(context, ref);
    final r = ring;
    if (r == null) return face;
    return Container(
      width: size,
      height: size,
      foregroundDecoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: r, width: size >= 32 ? 2.5 : 1.5)),
      child: face,
    );
  }

  Widget _face(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(shape: BoxShape.circle, gradient: b.heroGradient),
      child: Text(
        initials(name),
        style: TextStyle(fontSize: size * 0.36, fontWeight: FontWeight.w800, color: b.fillForeground, letterSpacing: -0.2),
      ),
    );
    final url = image;
    if (url == null || url.isEmpty) return fallback;
    final api = ref.watch(servicesProvider).api;
    return ClipOval(
      child: SizedBox(
        width: size,
        height: size,
        child: Image.network(
          api.resolve(url),
          key: ValueKey(url),
          headers: api.authHeaders,
          fit: BoxFit.cover,
          // Decodificar al tamaño en pantalla: una foto de 512 px no ocupa memoria de más.
          cacheWidth: (size * MediaQuery.devicePixelRatioOf(context)).round(),
          frameBuilder: (_, child, frame, sync) => sync
              ? child
              : Stack(
                  fit: StackFit.expand,
                  children: [
                    fallback,
                    AnimatedOpacity(
                      opacity: frame == null ? 0 : 1,
                      duration: const Duration(milliseconds: 260),
                      child: child,
                    ),
                  ],
                ),
          errorBuilder: (_, _, _) => fallback,
        ),
      ),
    );
  }
}

/// Opciones en fila: píldoras con la elegida en el degradado de la marca (ver [PillChoice]).
class ChoiceRow<T> extends StatelessWidget {
  const ChoiceRow({super.key, required this.options, required this.selected, required this.label, required this.onSelect, this.onDark = false});
  final List<T> options;
  final T? selected;
  final String Function(T) label;
  final ValueChanged<T> onSelect;
  final bool onDark;

  @override
  Widget build(BuildContext context) =>
      PillChoice<T>(options: options, selected: selected, label: label, onSelect: onSelect, onDark: onDark);
}
