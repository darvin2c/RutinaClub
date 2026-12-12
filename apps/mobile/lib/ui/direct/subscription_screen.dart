import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../catalog/models.dart';
import '../../core/theme/app_theme.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import '../pro/my_plan_screen.dart' show plansUrl;
import '../pro/pro_common.dart';

/// La suscripción del directo, con su error a la vista (la del chat lo calla para no estorbar).
final mySubscriptionProvider = FutureProvider.autoDispose<Subscription>(
  (ref) => ref.read(servicesProvider).coach.subscription(),
);

/// Días que le quedan de prueba, contando hoy (hasta el final del día en que vence).
int trialDaysLeft(DateTime endsAt, DateTime now) {
  final end = DateTime(endsAt.year, endsAt.month, endsAt.day);
  final today = DateTime(now.year, now.month, now.day);
  return end.difference(today).inDays;
}

/// Una línea para Mi cuenta: en qué está su suscripción.
String subscriptionSummary(Subscription s, DateTime now) {
  final ends = s.trialEndsAt;
  return switch (s.status) {
    'trial' when ends != null => switch (trialDaysLeft(ends, now)) {
      <= 0 => 'Prueba gratis · hoy es el último día',
      1 => 'Prueba gratis · queda 1 día',
      final d => 'Prueba gratis · quedan $d días',
    },
    'active' => 'Activa',
    'lapsed' => 'Tu entrenador IA está en pausa',
    _ => 'Tu prueba empieza cuando uses a tu entrenador IA',
  };
}

/// Mi suscripción (directo): la prueba, activa o vencida. Sin montos (D3): los planes están en la
/// web. Al vencer, su plan y su historial siguen; solo su entrenador IA queda en pausa.
class SubscriptionScreen extends ConsumerWidget {
  const SubscriptionScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sub = ref.watch(mySubscriptionProvider);
    return Scaffold(
      backgroundColor: context.grays.canvas,
      appBar: const ProAppBar(title: 'Mi suscripción'),
      body: AsyncBody<Subscription>(
        value: sub,
        onRetry: () => ref.invalidate(mySubscriptionProvider),
        loading: const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 4)),
        builder: (s) => _Body(sub: s),
      ),
    );
  }
}

class _Body extends StatelessWidget {
  const _Body({required this.sub});
  final Subscription sub;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    final now = clock.now();
    final ends = sub.trialEndsAt;
    final date = ends == null ? null : DateFormat("EEEE d 'de' MMMM", 'es_PE').format(ends);
    final lapsed = sub.status == 'lapsed';
    final (eyebrow, title, detail) = switch (sub.status) {
      'trial' when ends != null => (
        'Prueba gratis',
        switch (trialDaysLeft(ends, now)) {
          <= 0 => 'Hoy es tu último día',
          1 => 'Te queda 1 día',
          final d => 'Te quedan $d días',
        },
        'Tu prueba va hasta el $date. Después, tu plan sigue siendo tuyo.',
      ),
      'active' => ('Activa', 'Tu entrenador IA está contigo', 'Conversa contigo y ajusta tu plan cuando lo necesitas.'),
      'lapsed' => (
        'En pausa',
        'Tu prueba terminó',
        '${date == null ? 'Terminó' : 'Terminó el $date'}. Tu plan sigue aquí y puedes seguir entrenándolo.',
      ),
      // La API la arranca al crear el espacio o, en los de antes, la primera vez que lo usa.
      _ => (
        'Sin empezar',
        'Tu prueba gratis te espera',
        'Empieza la primera vez que le escribes a tu entrenador IA o le pides tu plan.',
      ),
    };
    return Column(
      children: [
        Expanded(
          child: ListView(
            key: const Key('my-subscription'),
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
            children: [
              Surface(
                key: Key('subscription-${sub.status}'),
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Eyebrow(eyebrow.toUpperCase(), dot: true, color: lapsed ? g.mutedForeground : b.fill),
                    const SizedBox(height: 8),
                    Text(title, style: RcFont.title(26, color: g.foreground)),
                    const SizedBox(height: 6),
                    Text(detail, style: TextStyle(fontSize: 15.5, height: 1.45, color: g.mutedForeground)),
                  ],
                ),
              ),
              const SectionLabel('Siempre es tuyo'),
              const _Includes(
                items: [
                  (Icons.fitness_center_rounded, 'Tu rutina y tu dieta'),
                  (Icons.check_circle_outline_rounded, 'Registrar tus entrenamientos y tus comidas'),
                  (Icons.insights_rounded, 'Tu progreso y tu historial'),
                ],
              ),
              SectionLabel('Con tu entrenador IA', trailing: lapsed ? 'En pausa' : null),
              _Includes(
                paused: lapsed,
                items: const [
                  (Icons.chat_bubble_outline_rounded, 'Conversar cuando lo necesites'),
                  (Icons.tune_rounded, 'Que ajuste tu plan cada semana con tu avance'),
                  (Icons.bolt_rounded, 'Cambios de solo hoy: poco tiempo, sin equipo o una molestia'),
                ],
              ),
            ],
          ),
        ),
        DecoratedBox(
          decoration: BoxDecoration(color: g.card, border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.6)))),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  BrandButton(
                    key: const Key('subscription-cta'),
                    label: sub.status == 'active' ? 'Ver planes' : 'Seguir con mi entrenador IA',
                    icon: sub.status == 'active' ? null : Icons.auto_awesome_rounded,
                    secondary: sub.status == 'active',
                    onTap: () => launchUrl(plansUrl, mode: LaunchMode.externalApplication),
                  ),
                  const SizedBox(height: 8),
                  const Muted('Los planes y el pago están en rutinaclub.com.', size: 12.5, align: TextAlign.center),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _Includes extends StatelessWidget {
  const _Includes({required this.items, this.paused = false});
  final List<(IconData, String)> items;
  final bool paused;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Surface(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: Column(
        children: [
          for (final (icon, text) in items)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: Row(
                children: [
                  Icon(icon, size: 22, color: paused ? g.mutedForeground : b.fill),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Text(
                      text,
                      style: TextStyle(fontSize: 15, height: 1.35, color: paused ? g.mutedForeground : g.foreground),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
