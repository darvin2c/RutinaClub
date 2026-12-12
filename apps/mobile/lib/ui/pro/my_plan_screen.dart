import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../catalog/models.dart';
import '../../core/theme/app_theme.dart';
import '../../state/catalog.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import 'client_screen.dart' show AiRule;
import 'pro_common.dart';

/// La página de planes de la web: la app no muestra montos (D3).
final plansUrl = Uri.parse('https://rutinaclub.com/planes');

const _months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const _short = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];

/// Quién puede ver Mi plan: el dueño o un admin del espacio activo.
bool canSeePlan(WidgetRef ref) {
  final m = ref.watch(activeMembershipProvider);
  return m != null && (m.role.name == 'owner' || m.role.name == 'admin');
}

/// Mi plan (prototipo `plan.html`): cuántos usuarios se cobran este mes y cómo se cuentan. Solo
/// conteos, sin montos: "Ver planes" abre la web.
class MyPlanScreen extends ConsumerWidget {
  const MyPlanScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(billingSummaryProvider);
    return Scaffold(
      backgroundColor: context.grays.canvas,
      appBar: const ProAppBar(title: 'Mi plan'),
      body: AsyncBody<BillingSummary?>(
        value: summary,
        onRetry: () => ref.invalidate(billingSummaryProvider),
        loading: const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 5)),
        builder: (s) => s == null
            ? const Center(
                key: Key('plan-soon'),
                child: Padding(
                  padding: EdgeInsets.all(28),
                  child: Muted(
                    'Muy pronto verás aquí cuántos usuarios activos tienes y cuántos se cobran este mes.',
                    size: 16,
                    align: TextAlign.center,
                  ),
                ),
              )
            : _Body(summary: s),
      ),
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body({required this.summary});
  final BillingSummary summary;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = summary;
    final g = context.grays;
    final org = ref.watch(activeMembershipProvider)?.org;
    final kind = switch (org?.kind) {
      'trainer' => 'Independiente',
      'gym' => 'Gimnasio',
      _ => 'Tu espacio',
    };
    final closes = s.closesOn;
    final next = DateTime(closes.year, closes.month + 1);
    final joined = s.joinedThisMonth;
    return Column(
      children: [
        Expanded(
          child: ListView(
            key: const Key('my-plan'),
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
            children: [
              Row(
                children: [
                  PersonAvatar(name: org?.name ?? '', size: 48),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(org?.name ?? '', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                        Muted('$kind · pagas por usuario', size: 14.5),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: _Big(
                        label: 'Activos hoy',
                        value: s.activeToday,
                        detail: joined == 0 ? 'Nadie nuevo este mes' : (joined == 1 ? '1 entró este mes' : '$joined entraron este mes'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _Big(
                        key: const Key('plan-billable'),
                        label: 'Se cobran este mes',
                        value: s.billable,
                        detail: 'Cierra el ${closes.day} de ${_months[closes.month - 1]}',
                        dark: true,
                      ),
                    ),
                  ],
                ),
              ),
              const SectionLabel('Cómo se cuenta'),
              Surface(
                padding: EdgeInsets.zero,
                child: Column(
                  children: [
                    _Line(
                      title: 'Activos hoy',
                      detail: s.fromCatalogThisMonth == 0
                          ? 'Clientes con su membresía activa'
                          : (s.fromCatalogThisMonth == 1
                                ? 'Uno llegó del catálogo este mes'
                                : '${s.fromCatalogThisMonth} llegaron del catálogo este mes'),
                      value: s.activeToday,
                    ),
                    _Line(title: 'Pausados este mes', detail: 'Usaron la app antes de pausarlos', value: s.pausedAfterUse),
                    _Line(title: 'Se cobran', detail: 'Todo usuario que usó la app en el mes', value: s.billable, strong: true),
                    _Line(
                      title: 'Invitaciones sin aceptar',
                      detail: 'No se cobran hasta que entren',
                      value: s.pendingInvitations,
                      faint: true,
                      last: true,
                    ),
                  ],
                ),
              ),
              if (s.history.length > 1) ...[const SectionLabel('Últimos meses'), _History(history: s.history)],
              const SizedBox(height: 18),
              AiRule(
                child: Text(
                  'Si pausas a alguien antes del 1 de ${_months[next.month - 1]}, no se cobra en ${_months[next.month - 1]}. Los clientes que te llegan del catálogo no pagan comisión.',
                  style: TextStyle(fontSize: 15.5, height: 1.45, color: g.foreground),
                ),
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
                children: [
                  BrandButton(
                    key: const Key('plan-see-plans'),
                    label: 'Ver planes',
                    onTap: () => launchUrl(plansUrl, mode: LaunchMode.externalApplication),
                  ),
                  const SizedBox(height: 10),
                  BrandButton(
                    key: const Key('plan-manage'),
                    label: 'Pausar o reactivar usuarios',
                    secondary: true,
                    onTap: () => context.go('/pro/clientes'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _Big extends StatelessWidget {
  const _Big({super.key, required this.label, required this.value, required this.detail, this.dark = false});
  final String label;
  final int value;
  final String detail;
  final bool dark;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final fg = dark ? Colors.white : g.foreground;
    final muted = dark ? Colors.white.withValues(alpha: 0.72) : g.mutedForeground;
    return Container(
      padding: const EdgeInsets.fromLTRB(18, 18, 14, 18),
      decoration: BoxDecoration(color: dark ? inkOf(context) : g.card, borderRadius: BorderRadius.circular(26)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: muted)),
          const SizedBox(height: 8),
          Text('$value', style: RcFont.title(52, color: fg, height: 1)),
          const SizedBox(height: 10),
          Text(detail, style: TextStyle(fontSize: 14.5, height: 1.3, color: muted)),
        ],
      ),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({required this.title, required this.detail, required this.value, this.strong = false, this.faint = false, this.last = false});
  final String title;
  final String detail;
  final int value;
  final bool strong;
  final bool faint;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Container(
      decoration: BoxDecoration(
        color: strong ? g.secondary : null,
        border: last ? null : Border(bottom: BorderSide(color: g.border.withValues(alpha: 0.7))),
      ),
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 14),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: TextStyle(fontSize: 16.5, fontWeight: strong ? FontWeight.w800 : FontWeight.w500)),
                const SizedBox(height: 2),
                Muted(detail, size: 14),
              ],
            ),
          ),
          Text('$value', style: RcFont.title(22, color: faint ? g.mutedForeground : g.foreground)),
        ],
      ),
    );
  }
}

/// Barras de los últimos meses; antes del cambio se contaba por estado, no por uso.
class _History extends StatelessWidget {
  const _History({required this.history});
  final List<({String month, int billable, bool byUse})> history;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final top = history.map((h) => h.billable).fold<int>(1, (a, b) => a > b ? a : b);
    final mixed = history.any((h) => !h.byUse);
    return Surface(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            height: 120,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                for (final h in history)
                  Expanded(
                    child: Semantics(
                      label: '${_label(h.month)}: ${h.billable}',
                      excludeSemantics: true,
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          Text('${h.billable}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
                          const SizedBox(height: 4),
                          Container(
                            height: 80 * h.billable / top,
                            margin: const EdgeInsets.symmetric(horizontal: 7),
                            decoration: BoxDecoration(
                              color: h.byUse ? StatusColors.data : g.border,
                              borderRadius: BorderRadius.circular(6),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          Row(children: [for (final h in history) Expanded(child: Muted(_label(h.month), size: 12.5, align: TextAlign.center))]),
          if (mixed) ...[
            const SizedBox(height: 10),
            const Muted('En gris, los meses en que se contaba por estado; desde el cambio, por uso.', size: 12.5),
          ],
        ],
      ),
    );
  }

  static String _label(String month) {
    final m = int.tryParse(month.split('-').last);
    return m == null || m < 1 || m > 12 ? month : _short[m - 1];
  }
}
