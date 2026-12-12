import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/ficha_api.dart';
import '../../state/mode.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import 'ficha_editar.dart';

/// «Mi ficha» desde Perfil: el cliente y el directo corrigen sus datos y sus lesiones cuando quieran.
class MyFichaScreen extends ConsumerWidget {
  const MyFichaScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final direct = ref.watch(modeProvider) == AppMode.direct;
    return FichaEditScreen(
      api: MyFichaApi(ref.read(servicesProvider).api),
      title: 'Mi ficha',
      subtitle: direct
          ? 'Lo que sabe tu entrenador IA para armar tu plan. Corrígelo cuando algo cambie.'
          : 'Lo que ven tu profesional y la IA para armar tu plan. Corrígelo cuando algo cambie.',
      direct: direct,
      onSaved: () => ref.read(sessionProvider.notifier).refresh(),
    );
  }
}
