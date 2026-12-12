import 'package:material_ui/material_ui.dart';

import '../../catalog/models.dart';
import '../../core/theme/app_theme.dart';
import '../common.dart';
import '../fx/brand_fx.dart';

/// Su foto en un círculo o, sin foto, sus iniciales sobre el degradado de la marca (igual que
/// [PersonAvatar] en el resto de la app). [solid] y [color] quedan por compatibilidad.
class ProInitials extends StatelessWidget {
  const ProInitials({super.key, required this.initials, required this.color, this.size = 64, this.solid = false, this.image, this.name});
  final String initials;
  final String color;
  final double size;
  final bool solid;
  final String? image;
  final String? name;

  @override
  Widget build(BuildContext context) {
    if (image != null && image!.isNotEmpty) return ExcludeSemantics(child: PersonAvatar(name: name ?? initials, image: image, size: size));
    final b = context.brand;
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(shape: BoxShape.circle, gradient: b.heroGradient),
        child: Text(initials, style: RcFont.title(size * 0.36, color: b.fillForeground, height: 1)),
      ),
    );
  }
}

/// Estrellas de una reseña (llenas hasta [stars]).
class Stars extends StatelessWidget {
  const Stars({super.key, required this.stars, this.size = 18});
  final int stars;
  final double size;

  static const gold = Color(0xffe08a00);

  @override
  Widget build(BuildContext context) => Semantics(
    label: '$stars de 5 estrellas',
    excludeSemantics: true,
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 0; i < 5; i++)
          Icon(i < stars ? Icons.star_rounded : Icons.star_outline_rounded, size: size, color: i < stars ? gold : context.grays.border),
      ],
    ),
  );
}

/// Una etiqueta gris (especialidad, modalidad).
class Tag extends StatelessWidget {
  const Tag(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    decoration: BoxDecoration(color: context.grays.secondary, borderRadius: BorderRadius.circular(10)),
    child: Text(text, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: context.grays.foreground)),
  );
}

/// Una línea con ícono ("4,9 (38)", "Surco y online", "Responde en 1 h").
class IconLine extends StatelessWidget {
  const IconLine({super.key, required this.icon, required this.text, this.iconColor, this.bold});
  final IconData icon;
  final String text;
  final Color? iconColor;

  /// La parte en negrita al principio ("4,9").
  final String? bold;

  @override
  Widget build(BuildContext context) {
    final g = context.grays;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 17, color: iconColor ?? g.mutedForeground),
        const SizedBox(width: 5),
        Flexible(
          child: Text.rich(
            TextSpan(
              children: [
                if (bold != null) TextSpan(text: '$bold ', style: TextStyle(fontWeight: FontWeight.w800, color: g.foreground)),
                TextSpan(text: text),
              ],
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 14.5, color: g.mutedForeground),
          ),
        ),
      ],
    );
  }
}

/// La fila de un profesional en el catálogo.
/// Una fila del catálogo: quién es y dónde atiende, cómo lo puntúan, en qué se especializa y
/// "Ver perfil". Compacta: entran tres por pantalla.
class ProCardTile extends StatelessWidget {
  const ProCardTile({super.key, required this.card, required this.onTap});
  final ProCard card;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = card;
    final s = c.stats;
    final g = context.grays;
    final b = context.brand;
    // Qué hace, dónde y, si atiende en persona, a cuánto de ti (como en el catálogo antes).
    final near = c.distanceKm != null && c.distanceKm! >= 1 && c.modality.contains('presencial');
    final role = [if (c.roleLine.isNotEmpty) c.roleLine, if (near) '${c.distanceKm!.round()} km'].join(' · ');
    final response = responseText(s.responseMedianMinutes);
    final rating = s.rating;
    // excludeSemantics se lleva también el toque del InkWell: va aquí para que TalkBack la abra.
    return Semantics(
      button: true,
      onTap: onTap,
      label: [
        c.displayName,
        role,
        if (rating != null) '${ratingText(rating)} estrellas, ${s.reviewsCount} reseñas' else 'Nuevo',
      ].where((t) => t.isNotEmpty).join(', '),
      excludeSemantics: true,
      child: Material(
        color: g.card,
        borderRadius: BorderRadius.circular(24),
        child: InkWell(
          key: Key('pro-${c.userId}'),
          borderRadius: BorderRadius.circular(24),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 12, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ProInitials(initials: c.initials, color: c.color, size: 52, image: c.image, name: c.displayName),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            c.displayName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: RcFont.title(19, color: g.foreground, height: 1.15),
                          ),
                          if (role.isNotEmpty) ...[
                            const SizedBox(height: 3),
                            Text(
                              role,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: g.mutedForeground),
                            ),
                          ],
                          const SizedBox(height: 8),
                          // Puntuación y respuesta en un solo texto: si no entran en una línea (letra
                          // grande), siguen en la de abajo en vez de desbordar.
                          Text.rich(
                            TextSpan(
                              children: [
                                if (rating != null) ...[
                                  const WidgetSpan(
                                    alignment: PlaceholderAlignment.middle,
                                    child: Padding(
                                      padding: EdgeInsets.only(right: 3),
                                      child: Icon(Icons.star_rounded, size: 19, color: Stars.gold),
                                    ),
                                  ),
                                  TextSpan(
                                    text: ratingText(rating),
                                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: g.foreground),
                                  ),
                                  TextSpan(text: s.reviewsCount == 1 ? '  1 reseña' : '  ${s.reviewsCount} reseñas'),
                                ] else ...[
                                  WidgetSpan(
                                    alignment: PlaceholderAlignment.middle,
                                    child: Padding(
                                      padding: const EdgeInsets.only(right: 5),
                                      child: Icon(Icons.auto_awesome_rounded, size: 16, color: b.primary),
                                    ),
                                  ),
                                  TextSpan(
                                    text: 'Nuevo en Rutina Club',
                                    style: TextStyle(fontWeight: FontWeight.w700, color: b.primary),
                                  ),
                                ],
                                if (response != null)
                                  // Sin espacios que corten: «Responde en 6 h» baja entero a la línea siguiente, no «6» arriba y «h» abajo.
                                  TextSpan(
                                    text: '  ${'·  Responde en $response'.replaceAll(' ', '\u00A0')}',
                                    style: const TextStyle(fontSize: 12.5),
                                  ),
                              ],
                            ),
                            style: TextStyle(fontSize: 13.5, color: g.mutedForeground),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    // Una sola línea con las especialidades que entran enteras (ninguna cortada).
                    Expanded(child: _Specialties([for (final t in c.specialties.take(3)) specialtyLabel(t)])),
                    const SizedBox(width: 8),
                    // El toque es toda la tarjeta; esto lo dice con palabras.
                    ExcludeSemantics(
                      child: Container(
                        height: 36,
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: b.fill, borderRadius: BorderRadius.circular(18)),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text('Ver perfil', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: b.fillForeground)),
                            const SizedBox(width: 2),
                            Icon(Icons.chevron_right_rounded, size: 20, color: b.fillForeground),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Las especialidades que entran enteras en una línea, en orden; las que no, no se muestran.
class _Specialties extends StatelessWidget {
  const _Specialties(this.labels);
  final List<String> labels;

  static const _style = TextStyle(fontSize: 13, fontWeight: FontWeight.w700);
  static const _pad = 20.0; // 10 + 10 de la pastilla
  static const _gap = 6.0;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final scaler = MediaQuery.textScalerOf(context);
      // Se mide con la misma fuente con la que se pinta (la del tema).
      final style = DefaultTextStyle.of(context).style.merge(_style);
      final shown = <String>[];
      var used = 0.0;
      for (final l in labels) {
        final tp = TextPainter(text: TextSpan(text: l, style: style), textDirection: TextDirection.ltr, textScaler: scaler, maxLines: 1)
          ..layout();
        final w = tp.width + _pad + (shown.isEmpty ? 0 : _gap);
        tp.dispose();
        if (used + w > box.maxWidth) break;
        shown.add(l);
        used += w;
      }
      return Row(
        children: [
          for (final (i, l) in shown.indexed) ...[if (i > 0) const SizedBox(width: _gap), SpecialtyChip(l)],
        ],
      );
    },
  );
}

/// Una especialidad: en el tono suave de la marca, no gris.
class SpecialtyChip extends StatelessWidget {
  const SpecialtyChip(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(12)),
      child: Text(
        text,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: _Specialties._style.copyWith(color: b.softForeground),
      ),
    );
  }
}
