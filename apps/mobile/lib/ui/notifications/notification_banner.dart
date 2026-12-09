import 'dart:ui' show ImageFilter;

import 'package:flutter/physics.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import '../../models/notification.dart';
import '../fx/brand_fx.dart';
import 'notifications_screen.dart' show notificationIcon;

OverlayEntry? _bannerEntry;

/// Un aviso que llega con la app abierta: tarjeta que baja desde arriba en su propia franja (el
/// fondo opaco tapa la barra de la pantalla), se toca para abrirlo o se desliza hacia arriba.
void showNotificationBanner(OverlayState overlay, BrandColors brand, AppNotification n, {required VoidCallback onOpen}) {
  if (!overlay.mounted) return;
  _bannerEntry?.remove();
  _bannerEntry = null;
  HapticFeedback.lightImpact();
  late final OverlayEntry entry;
  entry = OverlayEntry(
    builder: (_) => _Banner(
      notification: n,
      brand: brand,
      onOpen: onOpen,
      onDone: () {
        if (_bannerEntry == entry) _bannerEntry = null;
        if (entry.mounted) entry.remove();
      },
    ),
  );
  _bannerEntry = entry;
  overlay.insert(entry);
}

class _Banner extends StatefulWidget {
  const _Banner({required this.notification, required this.brand, required this.onOpen, required this.onDone});
  final AppNotification notification;
  final BrandColors brand;
  final VoidCallback onOpen;
  final VoidCallback onDone;

  @override
  State<_Banner> createState() => _BannerState();
}

class _BannerState extends State<_Banner> with SingleTickerProviderStateMixin {
  late final _c = AnimationController.unbounded(vsync: this);
  bool _leaving = false;

  @override
  void initState() {
    super.initState();
    if (WidgetsBinding.instance.platformDispatcher.accessibilityFeatures.disableAnimations) {
      _c.value = 1;
    } else {
      _c.animateWith(SpringSimulation(const SpringDescription(mass: 1, stiffness: 300, damping: 22), 0, 1, 0));
    }
    Future<void>.delayed(const Duration(milliseconds: 5200), _leave);
  }

  Future<void> _leave() async {
    if (_leaving || !mounted) return;
    _leaving = true;
    await _c.animateTo(-0.2, duration: const Duration(milliseconds: 260), curve: Curves.easeInCubic);
    widget.onDone();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final b = widget.brand;
    final g = b.grays;
    final n = widget.notification;
    final top = MediaQuery.paddingOf(context).top;
    final canvas = g.canvas;
    return Positioned(
      left: 0,
      right: 0,
      top: 0,
      child: AnimatedBuilder(
        animation: _c,
        builder: (context, child) {
          final v = _c.value;
          return Stack(
            children: [
              Positioned.fill(
                child: IgnorePointer(
                  child: Opacity(
                    opacity: v.clamp(0.0, 1.0),
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [canvas, canvas, canvas.withValues(alpha: 0)],
                          stops: const [0, 0.8, 1],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: EdgeInsets.fromLTRB(12, top + 6, 12, 26),
                child: Opacity(
                  opacity: v.clamp(0.0, 1.0),
                  child: Transform.translate(offset: Offset(0, (v - 1) * 90), child: child),
                ),
              ),
            ],
          );
        },
        child: Material(
          type: MaterialType.transparency,
          child: GestureDetector(
            key: const Key('notification-banner'),
            onVerticalDragUpdate: (d) {
              if (d.delta.dy < -2) _leave();
            },
            onTap: () {
              widget.onOpen();
              _leave();
            },
            child: Semantics(
              liveRegion: true,
              button: true,
              label: 'Aviso: ${n.title}. ${n.body}',
              excludeSemantics: true,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(24),
                child: BackdropFilter(
                  filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(12, 12, 16, 12),
                    decoration: BoxDecoration(
                      color: b.dark ? const Color(0xFF1E2026) : Colors.white,
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(color: b.fill.withValues(alpha: 0.25)),
                      boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.14), blurRadius: 26, offset: const Offset(0, 10))],
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(gradient: b.heroGradient, borderRadius: BorderRadius.circular(14)),
                          child: Icon(notificationIcon(n.kind), size: 20, color: b.fillForeground),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                n.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: g.foreground),
                              ),
                              if (n.body.isNotEmpty)
                                Text(
                                  n.body,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(fontSize: 13, height: 1.3, fontWeight: FontWeight.w600, color: g.mutedForeground),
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
          ),
        ),
      ),
    );
  }
}
