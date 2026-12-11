import 'package:material_ui/material_ui.dart';

import '../../catalog/models.dart';
import '../../core/theme/app_theme.dart';
import '../common.dart';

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

/// Sin fotos de personas: sus iniciales sobre su color ([solid]: el color lleno, letras blancas).
class ProInitials extends StatelessWidget {
  const ProInitials({super.key, required this.initials, required this.color, this.size = 64, this.solid = false});
  final String initials;
  final String color;
  final double size;
  final bool solid;

  @override
  Widget build(BuildContext context) {
    final t = proTones(context, color);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: solid ? proColor(color) : t.soft,
          borderRadius: BorderRadius.circular(size * 0.3),
        ),
        child: Text(
          initials,
          style: RcFont.title(size * 0.36, color: solid ? Colors.white : t.ink, height: 1),
        ),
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
class ProCardTile extends StatelessWidget {
  const ProCardTile({super.key, required this.card, required this.onTap});
  final ProCard card;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = card;
    final s = c.stats;
    final where = modalityText(c.modality, c.districts);
    final response = responseText(s.responseMedianMinutes);
    return Semantics(
      button: true,
      label: '${c.displayName}, ${c.headline}',
      child: Material(
        color: context.grays.card,
        borderRadius: BorderRadius.circular(26),
        child: InkWell(
          key: Key('pro-${c.userId}'),
          borderRadius: BorderRadius.circular(26),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ProInitials(initials: c.initials, color: c.color, size: 60),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(c.displayName, style: RcFont.title(19, color: context.grays.foreground)),
                      const SizedBox(height: 2),
                      Muted(c.headline, size: 14.5, maxLines: 2),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 12,
                        runSpacing: 4,
                        children: [
                          if (s.rating != null)
                            IconLine(
                              icon: Icons.star_rounded,
                              iconColor: Stars.gold,
                              bold: ratingText(s.rating!),
                              text: '(${s.reviewsCount})',
                            )
                          else
                            const IconLine(icon: Icons.auto_awesome_rounded, text: 'Nuevo en Rutina Club'),
                          if (where.isNotEmpty)
                            IconLine(
                              icon: c.modality.contains('presencial') ? Icons.place_outlined : Icons.language_rounded,
                              text: c.distanceKm != null && c.distanceKm! >= 1 && c.modality.contains('presencial')
                                  ? '$where · ${c.distanceKm!.round()} km'
                                  : where,
                            ),
                        ],
                      ),
                      if (response != null) ...[
                        const SizedBox(height: 4),
                        IconLine(icon: Icons.schedule_rounded, text: 'Responde en $response'),
                      ],
                      if (c.specialties.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        Wrap(spacing: 6, runSpacing: 6, children: [for (final t in c.specialties.take(3)) Tag(specialtyLabel(t))]),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
