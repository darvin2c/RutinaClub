import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../state/session.dart';
import '../common.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  late final _name = TextEditingController(text: ref.read(meProvider)?.name);
  late final _phone = TextEditingController(text: ref.read(meProvider)?.phone);
  bool _busy = false;

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      context.toast('Escribe tu nombre.', error: true);
      return;
    }
    setState(() => _busy = true);
    try {
      await ref.read(sessionProvider.notifier).updateProfile(name: _name.text.trim(), phone: _phone.text.trim());
      if (mounted) context.toast('Guardado');
    } catch (e) {
      if (mounted) context.toast(ApiException.from(e).message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Perfil')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          children: [
            Muted(me?.email ?? ''),
            const SizedBox(height: 16),
            TextField(
              key: const Key('profile-name'),
              controller: _name,
              textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(labelText: 'Nombre'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Teléfono', hintText: '+51 999 999 999'),
            ),
            const SizedBox(height: 20),
            FilledButton(onPressed: _busy ? null : _save, child: const Text('Guardar')),
            const SizedBox(height: 32),
            OutlinedButton.icon(
              key: const Key('sign-out'),
              onPressed: () async {
                await ref.read(sessionProvider.notifier).signOut();
              },
              icon: const Icon(Icons.logout_rounded),
              label: const Text('Salir'),
            ),
          ],
        ),
      ),
    );
  }
}
