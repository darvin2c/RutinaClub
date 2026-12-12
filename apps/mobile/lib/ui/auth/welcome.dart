import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart' show RcFont;
import '../brand/rc_logo.dart';
import '../common.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import 'entry.dart' show EntryMark;

/// La bienvenida: el producto a la vista. Arriba el logo; al centro, la conversación con la IA en
/// vivo (pides en una frase, la IA arma el borrador, lo apruebas); abajo el titular y los dos
/// botones, fijos.
class EntryWelcome extends StatelessWidget {
  const EntryWelcome({super.key, required this.onStart, required this.onLogin, this.onBack});
  final VoidCallback onStart;
  final VoidCallback onLogin;
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final pad = MediaQuery.paddingOf(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (b.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(
        systemNavigationBarColor: g.canvas,
        systemNavigationBarIconBrightness: b.dark ? Brightness.light : Brightness.dark,
      ),
      child: Scaffold(
        backgroundColor: g.canvas,
        // Sin campos: si el teclado sigue abierto al volver, la portada no se aprieta.
        resizeToAvoidBottomInset: false,
        body: LayoutBuilder(
          builder: (context, box) {
            // En una pantalla baja (o con la letra grande) el titular se achica y la bajada se va:
            // la conversación conserva su lugar.
            final tight = box.maxHeight / MediaQuery.textScalerOf(context).scale(1) < 700;
            return Padding(
          padding: EdgeInsets.only(top: pad.top, bottom: pad.bottom),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                height: 56,
                child: Row(
                  children: [
                    if (onBack != null)
                      IconButton(
                        key: const Key('entry-back'),
                        tooltip: 'Volver',
                        onPressed: onBack,
                        icon: Icon(Icons.arrow_back_rounded, color: g.foreground),
                      )
                    else
                      const SizedBox(width: 20),
                    const EntryMark(size: 34, canvas: true),
                    const SizedBox(width: 9),
                    Semantics(
                      label: 'Rutina Club',
                      excludeSemantics: true,
                      child: RcWordmark(capHeight: 13.5, color: g.foreground),
                    ),
                  ],
                ),
              ),
              const Expanded(
                child: Padding(padding: EdgeInsets.fromLTRB(16, 6, 16, 0), child: AiDemo()),
              ),
              Padding(
                padding: EdgeInsets.fromLTRB(24, tight ? 16 : 22, 24, 0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Semantics(
                      header: true,
                      child: Text.rich(
                        TextSpan(
                          children: [
                            const TextSpan(text: 'Tu plan de entreno y comida, '),
                            TextSpan(text: 'armado con IA.', style: TextStyle(color: b.primary)),
                          ],
                        ),
                        style: RcFont.title(tight ? 25 : 31, color: g.foreground, height: 1.08),
                      ),
                    ),
                    if (!tight) ...[
                      const SizedBox(height: 10),
                      Text(
                        'Con tu entrenador, tu nutricionista o por tu cuenta.',
                        style: TextStyle(fontSize: 16, height: 1.4, fontWeight: FontWeight.w500, color: g.mutedForeground),
                      ),
                    ],
                  ],
                ),
              ),
              Padding(
                padding: EdgeInsets.fromLTRB(24, tight ? 16 : 22, 24, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    BrandButton(key: const Key('go-start'), label: 'Empezar', onTap: onStart),
                    const SizedBox(height: 10),
                    BrandButton(key: const Key('go-login'), label: 'Ya tengo cuenta', secondary: true, onTap: onLogin),
                  ],
                ),
              ),
            ],
          ),
            );
          },
        ),
      ),
    );
  }
}

/// La conversación con la IA en vivo, en el naranja de la marca: el pedido se escribe solo, la IA
/// piensa, aparece el borrador fila por fila y se aprueba. Abajo, en qué paso va. Sin movimiento
/// (o en las capturas) queda el final: el borrador aprobado.
class AiDemo extends StatefulWidget {
  const AiDemo({super.key});

  @override
  State<AiDemo> createState() => _AiDemoState();
}

class _AiDemoState extends State<AiDemo> with SingleTickerProviderStateMixin {
  // Arranca con el borrador ya armado (se entiende al instante); luego da la vuelta entera.
  late final _t = AnimationController(vsync: this, duration: const Duration(seconds: 10), value: 0.6);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Motion.reduced(context)) {
      _t
        ..stop()
        ..value = 0.9;
    } else if (!_t.isAnimating) {
      _t.forward().then((_) {
        if (mounted) _t.repeat();
      });
    }
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Así funciona: pides una rutina en una frase, la IA arma el borrador y tú lo apruebas.',
    excludeSemantics: true,
    child: AnimatedBuilder(
      animation: _t,
      builder: (context, _) => _DemoFrame(t: _t.value),
    ),
  );
}

/// Un tramo de la vuelta, de 0 a 1 (curvado).
double _seg(double t, double from, double to, [Curve curve = Curves.easeOutCubic]) =>
    curve.transform(((t - from) / (to - from)).clamp(0.0, 1.0));

class _DemoFrame extends StatelessWidget {
  const _DemoFrame({required this.t});
  final double t;

  static const _ask = 'Rutina para Sofía: 3 días, cuida su rodilla.';
  static const _rows = [('Sentadilla a cajón', '3 × 10'), ('Puente de glúteo', '3 × 12'), ('Remo con banda', '3 × 12')];

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    // Al final de la vuelta todo se desvanece y vuelve a empezar.
    final fade = 1 - _seg(t, 0.95, 1.0);
    final stage = t < 0.3 ? 0 : (t < 0.66 ? 1 : 2);
    return DecoratedBox(
      decoration: BoxDecoration(color: b.fill, borderRadius: BorderRadius.circular(30)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
        child: Column(
          children: [
            Expanded(
              // La conversación se dibuja a 330 de ancho y se escala a lo que haya.
              child: FittedBox(
                fit: BoxFit.contain,
                // Es una ilustración que se escala entera: la letra del teléfono no la desarma.
                child: MediaQuery.withNoTextScaling(
                  child: SizedBox(
                    width: 330,
                    child: Opacity(opacity: fade, child: _Chat(t: t)),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 12),
            _Steps(stage: stage),
          ],
        ),
      ),
    );
  }
}

class _Chat extends StatelessWidget {
  const _Chat({required this.t});
  final double t;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final typed = (_DemoFrame._ask.length * _seg(t, 0.03, 0.27, Curves.linear)).round();
    final thinking = t >= 0.28 && t < 0.38;
    final draft = _seg(t, 0.38, 0.46);
    final pressed = t >= 0.68 && t < 0.72;
    final approved = t >= 0.72;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: g.card, borderRadius: BorderRadius.circular(22)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(color: b.soft, shape: BoxShape.circle),
                child: Icon(Icons.auto_awesome_rounded, size: 16, color: b.softForeground),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Entrenador IA',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: g.foreground),
                ),
              ),
              Flexible(
                child: Text(
                  'Coach Karla',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mutedForeground),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          // El pedido, que se escribe solo.
          Align(
            alignment: Alignment.centerRight,
            child: Container(
              constraints: const BoxConstraints(maxWidth: 250),
              padding: const EdgeInsets.fromLTRB(13, 10, 13, 10),
              decoration: BoxDecoration(
                color: b.dark ? const Color(0xff2b2b2e) : const Color(0xff1f2128),
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(18),
                  topRight: Radius.circular(18),
                  bottomLeft: Radius.circular(18),
                  bottomRight: Radius.circular(6),
                ),
              ),
              child: Text.rich(
                TextSpan(
                  children: [
                    TextSpan(text: _DemoFrame._ask.substring(0, typed)),
                    // El resto, invisible: la burbuja no cambia de tamaño mientras se escribe.
                    TextSpan(
                      text: _DemoFrame._ask.substring(typed),
                      style: const TextStyle(color: Colors.transparent),
                    ),
                  ],
                ),
                style: const TextStyle(fontSize: 14, height: 1.35, fontWeight: FontWeight.w600, color: Colors.white),
              ),
            ),
          ),
          const SizedBox(height: 12),
          // El borrador siempre ocupa su lugar (la tarjeta no salta); aparece cuando la IA termina.
          Stack(
            children: [
              Opacity(
                opacity: draft,
                child: Transform.translate(
                  offset: Offset(0, 10 * (1 - draft)),
                  child: _Draft(t: t, pressed: pressed, approved: approved),
                ),
              ),
              if (thinking)
                Positioned(
                  left: 0,
                  top: 0,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                    decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(16)),
                    child: PulseDots(color: g.mutedForeground, size: 6),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Draft extends StatelessWidget {
  const _Draft({required this.t, required this.pressed, required this.approved});
  final double t;
  final bool pressed;
  final bool approved;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
      decoration: BoxDecoration(
        color: g.card,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: b.dark ? Colors.white.withValues(alpha: 0.1) : g.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'BORRADOR · DÍA 1',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 10.5, letterSpacing: 1.1, fontWeight: FontWeight.w800, color: b.primary),
                ),
              ),
              Icon(Icons.healing_rounded, size: 14, color: g.mutedForeground),
              const SizedBox(width: 4),
              Flexible(
                child: Text(
                  'Sin impacto',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: g.mutedForeground),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text('Piernas y espalda', style: RcFont.title(17, color: g.foreground)),
          const SizedBox(height: 6),
          for (final (i, (name, sets)) in _DemoFrame._rows.indexed)
            Opacity(
              opacity: _seg(t, 0.45 + i * 0.06, 0.5 + i * 0.06),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    Container(
                      width: 22,
                      height: 22,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(7)),
                      child: Text(
                        '${i + 1}',
                        style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: b.softForeground),
                      ),
                    ),
                    const SizedBox(width: 9),
                    Expanded(
                      child: Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: g.foreground),
                      ),
                    ),
                    Text(sets, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: g.mutedForeground)),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 8),
          AnimatedScale(
            scale: pressed ? 0.95 : 1,
            duration: const Duration(milliseconds: 120),
            child: Container(
              height: 40,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: approved ? b.soft : b.fill,
                borderRadius: BorderRadius.circular(14),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    approved ? Icons.check_circle_rounded : Icons.check_rounded,
                    size: 18,
                    color: approved ? b.softForeground : b.fillForeground,
                  ),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                    approved ? 'Aprobado: Sofía ya lo ve' : 'Aprobar',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: approved ? b.softForeground : b.fillForeground,
                    ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Los tres pasos bajo la conversación: el que va, en blanco.
class _Steps extends StatelessWidget {
  const _Steps({required this.stage});
  final int stage;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    const labels = ['Pides', 'La IA arma', 'Apruebas'];
    return Row(
      children: [
        for (final (i, label) in labels.indexed) ...[
          if (i > 0) const SizedBox(width: 6),
          Expanded(
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 260),
              height: 34,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: i == stage ? b.fillForeground : b.fillForeground.withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(17),
              ),
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: Text(
                    '${i + 1}  $label',
                    maxLines: 1,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: i == stage ? b.fill : b.fillForeground,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}
