import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../common.dart';
import '../shell.dart';

/// Las pestañas del profesional (prototipo B): crear es el pedido libre de Inicio, no una pestaña.
const proTabs = <NavTab>[
  (path: '/pro', label: 'Inicio', icon: Icons.home_outlined, selected: Icons.home_rounded),
  (path: '/pro/clientes', label: 'Clientes', icon: Icons.group_outlined, selected: Icons.group_rounded),
  (path: '/pro/mensajes', label: 'Mensajes', icon: Icons.chat_bubble_outline_rounded, selected: Icons.chat_bubble_rounded),
  (path: '/pro/biblioteca', label: 'Biblioteca', icon: Icons.menu_book_outlined, selected: Icons.menu_book_rounded),
];

class ProShell extends StatelessWidget {
  const ProShell({super.key, required this.location, required this.child});
  final String location;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    // La más específica gana: "/pro" es prefijo de todas.
    var index = 0;
    for (var i = 1; i < proTabs.length; i++) {
      if (location.startsWith(proTabs[i].path)) index = i;
    }
    // Íconos de la barra de estado según el fondo (la entrada los deja blancos sobre el naranja).
    final style = context.brand.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark;
    return Scaffold(
      extendBody: true,
      body: AnnotatedRegion<SystemUiOverlayStyle>(
        value: style.copyWith(statusBarColor: Colors.transparent),
        child: child,
      ),
      bottomNavigationBar: GlassNavBar(
        items: proTabs,
        index: index,
        onSelect: (i) => context.go(proTabs[i].path),
      ),
    );
  }
}
