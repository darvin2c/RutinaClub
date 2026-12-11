import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_theme.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../ficha/ficha_screen.dart';
import '../hilo/hilo.dart';

/// Inicio del usuario directo (entrena por su cuenta). La conversación con su entrenador IA llega
/// en la fase 2, con `/api/me/coach` (docs/API-IA.md §8); aquí ya entra en su modo y sabe qué viene.
class DirectHomeScreen extends ConsumerWidget {
  const DirectHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = context.brand;
    final session = ref.watch(sessionProvider);
    // Eligió «por mi cuenta» pero aún no termina su ficha: la API crea su espacio al terminarla.
    if (session.active?.org.kind != 'personal') return const FichaScreen(direct: true);
    final name = ref.watch(meProvider)?.firstName ?? '';
    final clearance = session.me?.clearance;
    return Scaffold(
      body: BrandBackdrop(
        child: SafeArea(
          child: ListView(
            key: const Key('direct-home'),
            padding: const EdgeInsets.fromLTRB(20, 28, 20, 24),
            children: [
              Text('Hola, $name.', style: RcFont.title(34, color: b.grays.foreground)),
              const SizedBox(height: 8),
              const Muted('Tu entrenador con IA arma tu rutina y tu dieta, y las ajusta según cómo te va.', size: 16),
              const SizedBox(height: 22),
              if (clearance?.needsClearance ?? false) ...[
                Surface(
                  key: const Key('direct-clearance'),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Eyebrow('Tu salud primero', dot: true),
                      const SizedBox(height: 10),
                      const Text(
                        'Falta el visto bueno de un médico para entrenar solo con la IA.',
                        style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, height: 1.3),
                      ),
                      const SizedBox(height: 12),
                      BrandButton(
                        key: const Key('direct-attest'),
                        label: 'Ya tengo su visto bueno',
                        compact: true,
                        onTap: () => ref.read(sessionProvider.notifier).attestClearance(),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
              ],
              Surface(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Eyebrow('Muy pronto', dot: true),
                    const SizedBox(height: 10),
                    const Text(
                      'Estamos terminando la conversación con tu entrenador IA.',
                      style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, height: 1.3),
                    ),
                    const SizedBox(height: 6),
                    const Muted('Te avisamos apenas esté lista.', size: 14.5),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              BrandButton(
                key: const Key('direct-invite'),
                label: 'Tengo una invitación',
                secondary: true,
                icon: Icons.mail_outline_rounded,
                onTap: () => context.push('/invitacion'),
              ),
              const SizedBox(height: 8),
              Center(
                child: TextButton(
                  onPressed: () => context.push('/perfil'),
                  child: const Text('Mi cuenta'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
