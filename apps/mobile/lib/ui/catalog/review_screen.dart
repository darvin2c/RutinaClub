import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../catalog/models.dart';
import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../state/catalog.dart';
import '../../state/services.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import 'catalog_common.dart';

const _starWords = ['', 'Mal', 'Regular', 'Bien', 'Muy bien', 'Excelente'];

/// "¿Cómo te va con Karla?" (prototipo `catalogo.html`, Puntuar). Se puede actualizar una vez por
/// mes; con texto, la moderación puede dejarla en revisión antes de publicarla.
class ReviewScreen extends ConsumerStatefulWidget {
  const ReviewScreen({super.key, required this.userId});
  final String userId;

  @override
  ConsumerState<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends ConsumerState<ReviewScreen> {
  final _text = TextEditingController();
  var _stars = 0;
  final _tags = <String>{};
  var _busy = false;
  var _seeded = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _seed(Reviewable r) {
    if (_seeded) return;
    _seeded = true;
    final e = r.existing;
    if (e == null) return;
    _stars = e.stars;
    _tags.addAll(e.tags);
    _text.text = e.comment ?? '';
  }

  Future<void> _publish(Reviewable r) async {
    setState(() => _busy = true);
    try {
      final review = await ref
          .read(servicesProvider)
          .catalog
          .review(widget.userId, stars: _stars, tags: _tags.toList(), comment: _text.text);
      ref
        ..invalidate(reviewableProvider)
        ..invalidate(proProfileProvider(widget.userId));
      if (!mounted) return;
      showToast(
        context,
        review.held ? 'Gracias. La revisamos antes de publicarla.' : 'Gracias: tu reseña ya ayuda a otros.',
      );
      context.canPop() ? context.pop() : context.go('/hoy');
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      showToast(context, ApiException.from(e).message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    final list = ref.watch(reviewableProvider);
    return Scaffold(
      backgroundColor: g.canvas,
      appBar: AppBar(
        backgroundColor: g.card,
        surfaceTintColor: Colors.transparent,
        shape: Border(bottom: BorderSide(color: g.border.withValues(alpha: 0.7))),
        leading: IconButton(
          tooltip: 'Cerrar',
          icon: const Icon(Icons.close_rounded),
          onPressed: () => context.canPop() ? context.pop() : context.go('/hoy'),
        ),
        titleSpacing: 0,
        title: const Text('Tu experiencia', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
      ),
      body: AsyncBody<List<Reviewable>>(
        value: list,
        onRetry: () => ref.invalidate(reviewableProvider),
        builder: (all) {
          final r = all.where((x) => x.userId == widget.userId).firstOrNull;
          if (r == null) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Muted('Podrás calificar a quien te entrene después de dos semanas juntos.', size: 16, align: TextAlign.center),
              ),
            );
          }
          _seed(r);
          final locked = r.canWriteAt != null && r.canWriteAt!.isAfter(DateTime.now());
          return _form(context, r, locked);
        },
      ),
    );
  }

  Widget _form(BuildContext context, Reviewable r, bool locked) {
    final g = context.grays;
    final pro = ref.watch(proProfileProvider(r.userId)).value;
    final weeks = r.weeksTogether;
    return Column(
      children: [
        Expanded(
          child: ListView(
            key: const Key('review-form'),
            padding: const EdgeInsets.fromLTRB(20, 24, 20, 20),
            children: [
              Center(
                child: pro == null
                    ? const SizedBox(height: 76)
                    : ProInitials(initials: pro.card.initials, color: pro.card.color, size: 76, image: pro.card.image, name: pro.card.displayName),
              ),
              const SizedBox(height: 16),
              Text('¿Cómo te va con ${r.firstName}?', textAlign: TextAlign.center, style: RcFont.title(28, color: g.foreground)),
              const SizedBox(height: 6),
              Muted(
                weeks <= 1 ? 'Llevan una semana' : 'Llevan $weeks semanas',
                size: 15.5,
                align: TextAlign.center,
              ),
              const SizedBox(height: 20),
              if (locked) ...[
                Notice(text: 'Ya la calificaste este mes. Podrás actualizarla desde el ${_day(r.canWriteAt!)}.'),
                const SizedBox(height: 16),
              ],
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  for (var i = 1; i <= 5; i++)
                    Semantics(
                      button: true,
                      selected: i == _stars,
                      label: '$i ${i == 1 ? 'estrella' : 'estrellas'}',
                      excludeSemantics: true,
                      child: IconButton(
                        key: Key('star-$i'),
                        iconSize: 46,
                        onPressed: locked
                            ? null
                            : () {
                                HapticFeedback.selectionClick();
                                setState(() => _stars = i);
                              },
                        icon: Icon(
                          i <= _stars ? Icons.star_rounded : Icons.star_outline_rounded,
                          color: i <= _stars ? const Color(0xfff59e0b) : g.border,
                        ),
                      ),
                    ),
                ],
              ),
              SizedBox(
                height: 24,
                child: Text(
                  _starWords[_stars],
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                ),
              ),
              const SizedBox(height: 16),
              Wrap(
                alignment: WrapAlignment.center,
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final e in reviewTagLabels.entries)
                    Pill(
                      key: Key('tag-${e.key}'),
                      label: e.value,
                      selected: _tags.contains(e.key),
                      onTap: locked
                          ? () {}
                          : () => setState(() => _tags.contains(e.key) ? _tags.remove(e.key) : _tags.add(e.key)),
                    ),
                ],
              ),
              const SizedBox(height: 22),
              const Text('Cuéntales a otros (opcional)', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
              const SizedBox(height: 8),
              TextField(
                key: const Key('review-comment'),
                controller: _text,
                enabled: !locked,
                minLines: 3,
                maxLines: 6,
                maxLength: 600,
                textCapitalization: TextCapitalization.sentences,
                style: const TextStyle(fontSize: 16),
                decoration: InputDecoration(
                  hintText: 'Qué te ayudó, qué le faltó…',
                  counterText: '',
                  filled: true,
                  fillColor: g.card,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(20)),
                ),
              ),
              const SizedBox(height: 8),
              const Muted('Se publica con tu nombre y la inicial de tu apellido.', size: 13.5),
            ],
          ),
        ),
        DecoratedBox(
          decoration: BoxDecoration(color: g.card, border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.6)))),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
              child: BrandButton(
                key: const Key('review-publish'),
                label: r.existing == null ? 'Publicar reseña' : 'Actualizar reseña',
                busy: _busy,
                onTap: _stars == 0 || locked ? null : () => _publish(r),
              ),
            ),
          ),
        ),
      ],
    );
  }

  static const _months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  static String _day(DateTime d) => '${d.day} de ${_months[d.month - 1]}';
}

/// La tarjeta de Hoy «¿Cómo te va con Karla?» (sale cuando la API la pide).
class ReviewPromptCard extends ConsumerWidget {
  const ReviewPromptCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(reviewableProvider).value?.where((x) => x.prompt).firstOrNull;
    if (r == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 18),
      child: Surface(
        key: const Key('review-prompt'),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('¿Cómo te va con ${r.firstName}?', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 2),
                  const Muted('Tu reseña ayuda a otros a elegir.', size: 14.5),
                ],
              ),
            ),
            const SizedBox(width: 10),
            BrandButton(
              key: const Key('review-open'),
              label: 'Puntuar',
              compact: true,
              height: 44,
              onTap: () => context.push('/puntuar/${r.userId}'),
            ),
          ],
        ),
      ),
    );
  }
}
