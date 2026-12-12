import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../common.dart';
import 'brand_fx.dart';
import 'glass_sheet.dart';
import 'motion.dart';

/// Hoja de vidrio para elegir de dónde sale una foto: cámara o galería.
Future<ImageSource?> showPhotoSourceSheet(BuildContext context, {String title = 'Agregar foto', String? subtitle}) =>
    showGlassSheet<ImageSource>(
      context,
      builder: (context) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.5)),
            if (subtitle != null) ...[const SizedBox(height: 4), Muted(subtitle, size: 13)],
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: _SourceTile(
                    key: const Key('source-camera'),
                    icon: Icons.photo_camera_rounded,
                    label: 'Tomar foto',
                    onTap: () => Navigator.pop(context, ImageSource.camera),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _SourceTile(
                    key: const Key('source-gallery'),
                    icon: Icons.photo_library_rounded,
                    label: 'Galería',
                    onTap: () => Navigator.pop(context, ImageSource.gallery),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );

class _SourceTile extends StatelessWidget {
  const _SourceTile({super.key, required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    return Semantics(
      button: true,
      label: label,
      onTap: onTap, // excludeSemantics se lleva el del Pressable
      excludeSemantics: true,
      child: Pressable(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 18),
          decoration: BoxDecoration(color: b.soft, borderRadius: BorderRadius.circular(20)),
          child: Column(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(shape: BoxShape.circle, gradient: b.heroGradient),
                child: Icon(icon, color: b.fillForeground),
              ),
              const SizedBox(height: 8),
              Text(
                label,
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: b.softForeground),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
