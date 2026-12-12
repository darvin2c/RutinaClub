import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../catalog/models.dart';
import '../../core/api/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../state/catalog.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/glass_sheet.dart';
import '../fx/kit.dart';
import '../hilo/hilo.dart';
import 'catalog_common.dart';

/// El perfil público de un profesional: sus cifras de 90 días, su especialidad, reseñas y
/// "Contratar". La tarifa la acuerdan entre ellos: aquí no hay precios.
class ProProfileScreen extends ConsumerWidget {
  const ProProfileScreen({super.key, required this.userId});
  final String userId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(proProfileProvider(userId));
    final g = context.grays;
    return Scaffold(
      backgroundColor: g.canvas,
      body: AsyncBody<ProProfile>(
        value: profile,
        onRetry: () => ref.invalidate(proProfileProvider(userId)),
        loading: const SafeArea(child: Padding(padding: EdgeInsets.all(20), child: SkeletonRows(rows: 5))),
        builder: (p) => _Body(profile: p),
      ),
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body({required this.profile});
  final ProProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = profile;
    final s = p.card.stats;
    final g = context.grays;
    // La cabecera en el tono de Rutina Club, como su avatar (no en el color de su espacio).
    final band = Color.alphaBlend(context.brand.fill.withValues(alpha: context.brand.dark ? 0.2 : 0.1), g.card);
    final response = responseText(s.responseMedianMinutes);
    final pending = ref.watch(myHireRequestsProvider).value?.where((r) => r.pending).firstOrNull;
    final mine = pending?.toUserId == p.userId;
    final places = [
      for (final d in p.card.districts)
        if (p.card.modality.contains('presencial')) 'Presencial en $d',
      if (p.card.modality.contains('online')) 'Online',
    ];
    final top = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: context.brand.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: Column(
        children: [
          Expanded(
            child: ListView(
              key: const Key('pro-profile'),
              padding: EdgeInsets.zero,
              children: [
                Container(
                  color: band,
                  padding: EdgeInsets.fromLTRB(20, top + 4, 20, 22),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Align(
                        alignment: Alignment.centerLeft,
                        child: IconButton(
                          key: const Key('profile-back'),
                          tooltip: 'Atrás',
                          icon: const Icon(Icons.arrow_back_rounded),
                          onPressed: () => context.canPop() ? context.pop() : context.go('/profesionales'),
                        ),
                      ),
                      const SizedBox(height: 10),
                      ProInitials(initials: p.card.initials, color: p.card.color, size: 92, image: p.card.image, name: p.card.displayName),
                      const SizedBox(height: 18),
                      Semantics(header: true, child: Text(p.card.displayName, style: RcFont.title(34, color: g.foreground))),
                      const SizedBox(height: 4),
                      // Lo mismo que en su tarjeta: qué hace y dónde atiende.
                      if (p.card.roleLine.isNotEmpty) Muted(p.card.roleLine, size: 16),
                      const SizedBox(height: 18),
                      _Stats([
                        (s.rating == null ? 'Nuevo' : ratingText(s.rating!), s.reviewsCount == 1 ? '1 reseña' : '${s.reviewsCount} reseñas'),
                        ('${s.activeClients}', 'clientes activos'),
                        (response ?? '—', 'responde'),
                        (s.compliancePct == null ? '—' : '${s.compliancePct} %', 'cumplen su plan'),
                      ]),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (p.bio.trim().isNotEmpty || p.card.headline.trim().isNotEmpty) ...[
                        const _Label('Especialidad'),
                        // Su frase ("En una línea") abre la sección, con su voz.
                        if (p.card.headline.trim().isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              p.card.headline.trim(),
                              style: const TextStyle(fontSize: 17.5, fontWeight: FontWeight.w800, height: 1.35),
                            ),
                          ),
                        if (p.bio.trim().isNotEmpty) Text(p.bio.trim(), style: const TextStyle(fontSize: 16.5, height: 1.5)),
                        const SizedBox(height: 12),
                      ],
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          for (final t in p.card.specialties) SpecialtyChip(specialtyLabel(t)),
                          for (final t in places) Tag(t),
                        ],
                      ),
                      if (p.reviews.isNotEmpty) ...[
                        _Label(
                          'Reseñas',
                          action: s.reviewsCount > p.reviews.length ? 'Ver las ${s.reviewsCount}' : null,
                          onAction: () => _allReviews(context, p),
                        ),
                        Surface(
                          padding: const EdgeInsets.fromLTRB(18, 6, 18, 6),
                          child: Column(
                            children: [
                              for (var i = 0; i < p.reviews.length; i++) ...[
                                if (i > 0) Divider(height: 1, color: g.border.withValues(alpha: 0.7)),
                                ReviewTile(review: p.reviews[i]),
                              ],
                            ],
                          ),
                        ),
                      ],
                      const SizedBox(height: 18),
                      Muted(
                        'Cifras de los últimos 90 días en Rutina Club. La tarifa de ${p.firstName} la acuerdan entre ustedes.',
                        size: 13.5,
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              color: g.card,
              border: Border(top: BorderSide(color: g.border.withValues(alpha: 0.6))),
            ),
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
                child: mine
                    ? BrandButton(
                        key: const Key('profile-pending'),
                        label: 'Ver tu solicitud',
                        secondary: true,
                        onTap: () => context.push('/solicitud/${pending!.id}'),
                      )
                    : BrandButton(
                        key: const Key('profile-hire'),
                        label: p.acceptsClients ? 'Contratar a ${p.firstName}' : 'No recibe clientes por ahora',
                        onTap: p.acceptsClients ? () => showHireSheet(context, p) : null,
                      ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _allReviews(BuildContext context, ProProfile p) =>
      showGlassSheet<void>(context, builder: (_) => Padding(padding: sheetPadding, child: _AllReviews(profile: p)));
}

/// Las cuatro cifras: en una fila si entran a su tamaño; si no (pantalla angosta o letra grande),
/// en dos filas de dos, del mismo alto, antes que partir "responde" en dos.
class _Stats extends StatelessWidget {
  const _Stats(this.items);
  final List<(String, String)> items;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final scale = MediaQuery.textScalerOf(context).scale(100) / 100;
      final perRow = box.maxWidth / scale >= 330 ? 4 : 2;
      Widget row(Iterable<(String, String)> cells) => IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (i, (v, l)) in cells.indexed) ...[if (i > 0) const SizedBox(width: 8), _Stat(value: v, label: l)],
          ],
        ),
      );
      return Column(
        children: [
          for (var i = 0; i < items.length; i += perRow) ...[
            if (i > 0) const SizedBox(height: 8),
            row(items.skip(i).take(perRow)),
          ],
        ],
      );
    },
  );
}

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label});
  final String value;
  final String label;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Container(
      padding: const EdgeInsets.fromLTRB(6, 12, 6, 12),
      decoration: BoxDecoration(color: context.grays.card, borderRadius: BorderRadius.circular(20)),
      child: Column(
        children: [
          FittedBox(fit: BoxFit.scaleDown, child: Text(value, style: RcFont.title(22, color: context.grays.foreground))),
          const SizedBox(height: 2),
          Muted(label, size: 12.5, align: TextAlign.center, maxLines: 2),
        ],
      ),
    ),
  );
}

class _Label extends StatelessWidget {
  const _Label(this.text, {this.action, this.onAction});
  final String text;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(2, 22, 2, 10),
    child: Row(
      children: [
        Expanded(child: Semantics(header: true, child: Eyebrow(text))),
        if (action != null)
          GestureDetector(
            onTap: onAction,
            child: Text(action!, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: context.brand.primary)),
          ),
      ],
    ),
  );
}

/// Una reseña: autor, estrellas, etiquetas, texto y la respuesta del profesional.
class ReviewTile extends StatelessWidget {
  const ReviewTile({super.key, required this.review, this.trailing});
  final Review review;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final r = review;
    final g = context.grays;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(r.author, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
              Stars(stars: r.stars),
            ],
          ),
          if (r.tags.isNotEmpty) ...[
            const SizedBox(height: 6),
            Muted(r.tags.map((t) => reviewTagLabels[t] ?? t).join(' · '), size: 13.5),
          ],
          if (r.comment != null) ...[
            const SizedBox(height: 6),
            Text(r.comment!, style: const TextStyle(fontSize: 15.5, height: 1.45)),
          ],
          if (r.held) ...[const SizedBox(height: 6), const Muted('En revisión: todavía no se publica.', size: 13)],
          if (r.reply != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
              decoration: BoxDecoration(color: g.secondary, borderRadius: BorderRadius.circular(14)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Muted('Respuesta', size: 12.5),
                  const SizedBox(height: 2),
                  Text(r.reply!.text, style: const TextStyle(fontSize: 14.5, height: 1.4)),
                ],
              ),
            ),
          ],
          ?trailing,
        ],
      ),
    );
  }
}

class _AllReviews extends ConsumerWidget {
  const _AllReviews({required this.profile});
  final ProProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final page = ref.watch(proReviewsProvider(profile.userId));
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.75),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Reseñas de ${profile.firstName}', style: RcFont.title(22, color: context.grays.foreground)),
          Flexible(
            child: AsyncBody<CatalogPage<Review>>(
              value: page,
              onRetry: () => ref.invalidate(proReviewsProvider(profile.userId)),
              builder: (p) => ListView(
                shrinkWrap: true,
                children: [for (final r in p.items) ReviewTile(review: r)],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// "Contratar a Karla": lo que verá ella, el mensaje y el aviso de que su cupo pasa a su cuenta.
Future<void> showHireSheet(BuildContext context, ProProfile profile) =>
    showGlassSheet<void>(context, barrierLabel: 'Cerrar contratar', builder: (_) => Padding(padding: sheetPadding, child: _HireSheet(profile: profile)));

class _HireSheet extends ConsumerStatefulWidget {
  const _HireSheet({required this.profile});
  final ProProfile profile;

  @override
  ConsumerState<_HireSheet> createState() => _HireSheetState();
}

class _HireSheetState extends ConsumerState<_HireSheet> {
  final _text = TextEditingController();
  var _share = true;
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final message = _text.text.trim();
    if (message.isEmpty) {
      setState(() => _error = 'Cuéntale en una línea qué buscas.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await ref
          .read(servicesProvider)
          .catalog
          .hire(widget.profile.userId, message: message, shareHistory: _share);
      ref.invalidate(myHireRequestsProvider);
      if (!mounted) return;
      final router = GoRouter.of(context);
      Navigator.of(context).pop();
      router.push('/solicitud/${r.id}');
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = ApiException.from(e).message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.profile;
    final g = context.grays;
    final name = p.firstName;
    final direct = ref.watch(sessionProvider).active?.org.kind == 'personal';
    return SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Contratar a $name', style: RcFont.title(28, color: g.foreground)),
          const SizedBox(height: 4),
          Muted(
            _share ? '$name verá tu ficha y tu avance para decidir.' : '$name verá solo tu ficha para decidir.',
            size: 15.5,
          ),
          const SizedBox(height: 16),
          Container(
            decoration: BoxDecoration(border: Border.all(color: g.border), borderRadius: BorderRadius.circular(22)),
            child: Column(
              children: [
                const _ShareRow(
                  icon: Icons.description_outlined,
                  title: 'Tu ficha',
                  detail: 'Tu objetivo, tu equipo y tus señales de salud',
                ),
                Divider(height: 1, indent: 16, endIndent: 16, color: g.border.withValues(alpha: 0.7)),
                _ShareRow(
                  key: const Key('hire-share'),
                  icon: Icons.fitness_center_rounded,
                  title: 'Tu historial y tu plan actual',
                  detail: _share ? '$name lo revisa y aprueba los cambios' : 'Empiezas de cero con $name',
                  value: _share,
                  onChanged: (v) => setState(() => _share = v),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text('Mensaje para $name', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          TextField(
            key: const Key('hire-message'),
            controller: _text,
            minLines: 2,
            maxLines: 4,
            maxLength: 500,
            textCapitalization: TextCapitalization.sentences,
            style: const TextStyle(fontSize: 16),
            decoration: InputDecoration(
              hintText: 'Hola $name, quiero…',
              counterText: '',
              errorText: _error,
              filled: true,
              fillColor: g.card,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(20)),
            ),
          ),
          const SizedBox(height: 10),
          Muted(
            direct
                ? 'Si acepta, eres su cliente y tu cupo pasa a su cuenta: ya no pagas la app.'
                : 'Si acepta, eres su cliente y tu cupo pasa a su cuenta.',
            size: 13.5,
          ),
          const SizedBox(height: 14),
          BrandButton(key: const Key('hire-send'), label: 'Enviar solicitud', busy: _busy, onTap: _send),
        ],
      ),
    );
  }
}

class _ShareRow extends StatelessWidget {
  const _ShareRow({super.key, required this.icon, required this.title, required this.detail, this.value, this.onChanged});
  final IconData icon;
  final String title;
  final String detail;

  /// null: siempre se comparte (la ficha).
  final bool? value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) {
    final row = Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 12, 14),
      child: Row(
        children: [
          Icon(icon, size: 22),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                Muted(detail, size: 14),
              ],
            ),
          ),
          if (value == null)
            const Padding(padding: EdgeInsets.only(right: 8), child: Icon(Icons.check_rounded))
          else
            Switch(value: value!, onChanged: onChanged),
        ],
      ),
    );
    return value == null ? row : MergeSemantics(child: row);
  }
}
