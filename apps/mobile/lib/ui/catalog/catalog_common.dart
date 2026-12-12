import 'package:material_ui/material_ui.dart';

import '../../catalog/models.dart';
import '../../core/theme/app_theme.dart';
import '../common.dart';
import '../fx/brand_fx.dart';

/// "#E91E63" → su color; el naranja de Rutina Club si no se entiende.
Color proColor(String hex) {
  final h = hex.replaceFirst('#', '');
  final v = int.tryParse(h.length == 6 ? 'ff$h' : h, radix: 16);
  return v == null ? const Color(0xffff5a1f) : Color(v);
}

/// El tono suave de fondo y el fuerte de las letras de un color de perfil.
({Color soft, Color ink}) proTones(BuildContext context, String hex) {
  final c = proColor(hex);
  final dark = context.brand.dark;
  return (
    soft: Color.alphaBlend(c.withValues(alpha: dark ? 0.26 : 0.13), context.grays.card),
    ink: dark ? Color.lerp(c, Colors.white, 0.35)! : Color.lerp(c, Colors.black, 0.28)!,
  );
}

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
    final role = c.roleLine;
    final response = responseText(s.responseMedianMinutes);
    final rating = s.rating;
    return Semantics(
      button: true,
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
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: g.mutedForeground),
                            ),
                          ],
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              if (rating != null) ...[
                                const Icon(Icons.star_rounded, size: 19, color: Stars.gold),
                                const SizedBox(width: 3),
                                Text(ratingText(rating), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: g.foreground)),
                                const SizedBox(width: 5),
                                Flexible(
                                  child: Text(
                                    s.reviewsCount == 1 ? '1 reseña' : '${s.reviewsCount} reseñas',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(fontSize: 13.5, color: g.mutedForeground),
                                  ),
                                ),
                              ] else ...[
                                Icon(Icons.auto_awesome_rounded, size: 16, color: b.primary),
                                const SizedBox(width: 5),
                                Flexible(
                                  child: Text(
                                    'Nuevo en Rutina Club',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: b.primary),
                                  ),
                                ),
                              ],
                              if (response != null) ...[
                                const SizedBox(width: 8),
                                Text('·', style: TextStyle(color: g.mutedForeground)),
                                const SizedBox(width: 8),
                                Flexible(
                                  child: Text(
                                    'Responde en $response',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(fontSize: 12.5, color: g.mutedForeground),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    // Una sola línea: si no entran enteras, se recortan con "…" (la tarjeta no crece).
                    Expanded(
                      child: Row(
                        children: [
                          for (final (i, t) in c.specialties.take(2).indexed) ...[
                            if (i > 0) const SizedBox(width: 6),
                            Flexible(child: _Specialty(specialtyLabel(t))),
                          ],
                        ],
                      ),
                    ),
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

/// Una especialidad: en el tono suave de la marca, no gris.
class _Specialty extends StatelessWidget {
  const _Specialty(this.text);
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
        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: b.softForeground),
      ),
    );
  }
}
