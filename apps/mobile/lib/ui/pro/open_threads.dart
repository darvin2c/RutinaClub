import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../pro/threads.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart' show showConfirmSheet;
import '../fx/kit.dart' show showToast;
import '../hilo/hilo.dart' show SkeletonRows;
import 'home.dart' show proHomeProvider;
import 'pro_common.dart';

/// Los hilos con la IA que quedaron abiertos en el espacio activo.
final openThreadsProvider = FutureProvider<List<OpenThread>>((ref) {
  ref.watch(activeOrgIdProvider);
  return ref.read(servicesProvider).pro.openThreads();
});

/// Descarta un hilo abierto, con confirmación: su borrador no llega a nadie y deja de estar para retomar.
Future<void> _discard(BuildContext context, WidgetRef ref, OpenThread t) async {
  final waiting = t.state == OpenThreadState.waitingClient;
  final ok = await showConfirmSheet(
    context,
    title: '¿Descartar «${t.title}»?',
    message: waiting
        ? 'Deja de esperar la respuesta y el borrador no llega a nadie. Si lo necesitas, lo vuelves a pedir.'
        : 'El borrador no llega a nadie y deja de estar para retomar. Si lo necesitas, lo vuelves a pedir.',
    confirm: 'Descartar',
    cancel: 'Cancelar',
    icon: Icons.delete_outline_rounded,
    danger: true,
  );
  if (!ok || !context.mounted) return;
  // La fila desaparece al refrescar: el contenedor, no el `ref` de la fila, hace el resto.
  final container = ProviderScope.containerOf(context, listen: false);
  try {
    await container.read(servicesProvider).pro.discardThread(t.id);
    if (!context.mounted) return;
    HapticFeedback.lightImpact();
    showToast(context, 'Descartaste «${t.title}».');
  } on ApiException catch (e) {
    if (context.mounted) showToast(context, e.message, error: true);
  } finally {
    container.invalidate(openThreadsProvider);
    // Inicio también (sus borradores por aprobar), en el cuadro siguiente: al refrescarse vuelve a pedir la lista,
    // y dos veces en el mismo cuadro Riverpod no lo deja.
    WidgetsBinding.instance.addPostFrameCallback((_) => container.invalidate(proHomeProvider));
  }
}

/// Abre el hilo y, al volver, vuelve a pedir la lista: si lo aprobó o lo descartó, ya no está abierto.
Future<void> _open(BuildContext context, WidgetRef ref, OpenThread t) async {
  await context.push(Uri(path: '/pro/hilo', queryParameters: {'id': t.id}).toString());
  ref.invalidate(openThreadsProvider);
}

/// En Inicio: «Para retomar», hasta tres hilos abiertos y «Ver todos». Sin ninguno, no ocupa lugar.
/// Se refresca con el Inicio (al aprobar uno, deja de estar abierto).
class OpenThreadsStrip extends ConsumerWidget {
  const OpenThreadsStrip({super.key});

  static const _shown = 3;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen(proHomeProvider, (_, _) => ref.invalidate(openThreadsProvider));
    final all = ref.watch(openThreadsProvider).value ?? const <OpenThread>[];
    if (all.isEmpty) return const SizedBox.shrink();
    return Column(
      key: const Key('open-threads'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel('Para retomar · ${all.length}'),
        _ThreadList(items: all.take(_shown).toList()),
        if (all.length > _shown)
          Center(
            child: TextButton(
              key: const Key('open-threads-all'),
              onPressed: () => context.push('/pro/hilos'),
              child: Text('Ver los ${all.length}'),
            ),
          ),
      ],
    );
  }
}

/// Todos los hilos abiertos, del más reciente al más viejo.
class OpenThreadsScreen extends ConsumerWidget {
  const OpenThreadsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(openThreadsProvider);
    return Scaffold(
      backgroundColor: context.grays.canvas,
      appBar: const ProAppBar(title: 'Para retomar', subtitle: 'Rutinas y dietas que dejaste a medias'),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(openThreadsProvider);
          await ref.read(openThreadsProvider.future).catchError((_) => <OpenThread>[]);
        },
        child: AsyncBody<List<OpenThread>>(
          value: list,
          onRetry: () => ref.invalidate(openThreadsProvider),
          loading: const Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 3)),
          builder: (all) => ListView(
            key: const Key('open-threads-list'),
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 32),
            children: [
              if (all.isEmpty)
                const Padding(
                  padding: EdgeInsets.only(top: 40),
                  child: Muted('Nada a medias: todo lo que armaste está aprobado o descartado.', size: 16, align: TextAlign.center),
                )
              else
                _ThreadList(items: all),
            ],
          ),
        ),
      ),
    );
  }
}

class _ThreadList extends StatelessWidget {
  const _ThreadList({required this.items});
  final List<OpenThread> items;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Surface(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) Divider(height: 1, indent: 66, color: g.border.withValues(alpha: 0.7)),
            _ThreadRow(thread: items[i]),
          ],
        ],
      ),
    );
  }
}

class _ThreadRow extends ConsumerWidget {
  const _ThreadRow({required this.thread});
  final OpenThread thread;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final g = b.grays;
    final t = thread;
    final ready = t.state == OpenThreadState.draftReady;
    final icon = t.adjust
        ? Icons.tune_rounded
        : t.diet
        ? Icons.restaurant_rounded
        : Icons.fitness_center_rounded;
    return Row(
      children: [
        Expanded(
          child: Semantics(
            button: true,
            label: '${t.title}. ${t.stateLabel}, ${agoText(t.lastActivityAt)}. Retomar',
            onTap: () => _open(context, ref, t),
            excludeSemantics: true,
            child: InkWell(
              key: Key('open-thread-${t.id}'),
              onTap: () => _open(context, ref, t),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 4, 12),
                child: Row(
                  children: [
                    Container(
                      width: 38,
                      height: 38,
                      decoration: BoxDecoration(color: ready ? b.soft : g.secondary, borderRadius: BorderRadius.circular(12)),
                      child: Icon(icon, size: 20, color: ready ? b.primary : g.foreground),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(t.title, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                          const SizedBox(height: 2),
                          Text.rich(
                            TextSpan(
                              children: [
                                TextSpan(
                                  text: t.stateLabel,
                                  style: TextStyle(fontWeight: FontWeight.w700, color: ready ? b.primary : g.mutedForeground),
                                ),
                                TextSpan(text: ' · ${agoText(t.lastActivityAt)}'),
                              ],
                            ),
                            style: TextStyle(fontSize: 13.5, height: 1.3, color: g.mutedForeground),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        IconButton(
          key: Key('open-thread-discard-${t.id}'),
          tooltip: 'Descartar ${t.title}',
          icon: Icon(Icons.close_rounded, size: 21, color: g.mutedForeground),
          onPressed: () => _discard(context, ref, t),
        ),
        const SizedBox(width: 4),
      ],
    );
  }
}
