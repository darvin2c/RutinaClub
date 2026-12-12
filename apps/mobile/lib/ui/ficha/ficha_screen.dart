import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api_client.dart';
import '../../core/brand/rutina_club_marca.dart';
import '../../core/theme/app_theme.dart';
import '../../models/profile.dart';
import '../../state/services.dart';
import '../../state/session.dart';
import '../common.dart';
import '../fx/brand_fx.dart';
import '../fx/kit.dart';
import '../fx/motion.dart';
import '../hilo/hilo.dart' show Eyebrow;

/// La ficha guiada: las preguntas vienen de la API (`GET /api/me/profile/questions`), un paso por
/// pantalla. Cada paso se guarda al seguir, así que si sale a la mitad no pierde lo respondido.
///
/// [direct]: entrena por su cuenta. Su último paso es el filtro de salud, que va junto con la
/// creación de su espacio (`POST /api/onboarding/direct`); con un «Sí» pide el visto bueno de un médico.
class FichaScreen extends ConsumerStatefulWidget {
  const FichaScreen({super.key, this.direct = false});

  final bool direct;

  @override
  ConsumerState<FichaScreen> createState() => _FichaScreenState();
}

enum _Phase { loading, failed, steps, clearance, done }

class _FichaScreenState extends ConsumerState<FichaScreen> {
  _Phase _phase = _Phase.loading;
  List<ProfileStep> _steps = const [];
  int _at = 0;
  final Map<String, Object?> _answers = {};
  final Set<String> _missing = {};
  final Map<String, TextEditingController> _text = {};
  final _dateFocus = FocusNode(debugLabel: 'fecha');
  bool _busy = false;
  String? _error;
  List<String> _flags = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    _dateFocus.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _phase = _Phase.loading;
      _error = null;
    });
    try {
      final steps = await ref.read(servicesProvider).account.profileQuestions(widget.direct ? 'direct' : 'invited');
      if (!mounted) return;
      setState(() {
        _steps = steps;
        _phase = steps.isEmpty ? _Phase.done : _Phase.steps;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _phase = _Phase.failed;
        _error = ApiException.from(e).message;
      });
    }
  }

  ProfileStep get _step => _steps[_at];

  TextEditingController _controller(String key) => _text.putIfAbsent(key, TextEditingController.new);

  bool _answered(ProfileField f) {
    final v = _answers[f.key];
    if (v == null) return false;
    if (v is List) return v.isNotEmpty;
    if (v is String) return v.trim().isNotEmpty;
    return true;
  }

  /// Lo de este paso, como lo espera `PUT /api/me/profile/answers`. Lo opcional vacío no se manda.
  Map<String, Object?> _stepAnswers() => {
    for (final f in _step.fields)
      if (_answered(f)) f.key: _answers[f.key],
  };

  Future<void> _next() async {
    final step = _step;
    final missing = {for (final f in step.fields) if (!f.optional && !_answered(f)) f.key};
    setState(() {
      _missing
        ..clear()
        ..addAll(missing);
      _error = null;
    });
    if (missing.isNotEmpty) {
      HapticFeedback.heavyImpact();
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _busy = true);
    try {
      final last = _at == _steps.length - 1;
      if (widget.direct && step.isHealth) {
        final parq = {for (final f in step.fields) f.key.substring('parq.'.length): _answers[f.key] == 'si'};
        final clearance = await ref.read(sessionProvider.notifier).finishDirect(parq);
        if (!mounted) return;
        _flags = clearance?.flags ?? const [];
        HapticFeedback.mediumImpact();
        setState(() => _phase = clearance?.needsClearance ?? false ? _Phase.clearance : _Phase.done);
        return;
      }
      await ref.read(servicesProvider).account.saveAnswers(step.key, _stepAnswers());
      if (!mounted) return;
      HapticFeedback.selectionClick();
      if (last) {
        await ref.read(sessionProvider.notifier).refresh();
        if (!mounted) return;
        setState(() => _phase = _Phase.done);
      } else {
        setState(() => _at++);
      }
    } catch (e) {
      if (!mounted) return;
      HapticFeedback.heavyImpact();
      setState(() => _error = ApiException.from(e).message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _back() {
    if (_phase == _Phase.steps && _at > 0) {
      setState(() {
        _at--;
        _missing.clear();
        _error = null;
      });
    } else if (context.canPop()) {
      context.pop();
    } else if (!widget.direct) {
      _later();
    }
  }

  /// El invitado puede dejarla para después: Hoy ya no se la abre sola en esta sesión.
  void _later() {
    ref.read(sessionProvider.notifier).profileAsked();
    context.go('/hoy');
  }

  Future<void> _attest() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final session = ref.read(sessionProvider.notifier);
      await session.attestClearance();
      await session.enterDirect();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = ApiException.from(e).message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Al terminar: por su cuenta entra a su espacio (el inicio cambia solo); invitado, a Hoy.
  Future<void> _finish() async {
    if (widget.direct) {
      setState(() => _busy = true);
      try {
        await ref.read(sessionProvider.notifier).enterDirect();
      } catch (e) {
        if (mounted) setState(() => _error = ApiException.from(e).message);
      } finally {
        if (mounted) setState(() => _busy = false);
      }
      return;
    }
    _later();
  }

  @override
  Widget build(BuildContext context) {
    final canBack = _phase == _Phase.steps && (_at > 0 || context.canPop() || !widget.direct);
    return PopScope(
      canPop: !(_phase == _Phase.steps && _at > 0),
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: Scaffold(
        body: BrandBackdrop(
          child: SafeArea(
            child: switch (_phase) {
              _Phase.loading => const Center(child: CircularProgressIndicator()),
              _Phase.failed => _Failed(message: _error, onRetry: _load),
              _Phase.steps => _stepView(canBack),
              _Phase.clearance => _clearanceView(),
              _Phase.done => _doneView(),
            },
          ),
        ),
      ),
    );
  }

  Widget _stepView(bool canBack) {
    final b = context.brand;
    final g = b.grays;
    final step = _step;
    final single = step.fields.length == 1;
    return Column(
      key: Key('ficha-${step.key}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 6, 20, 0),
          child: Row(
            children: [
              if (canBack)
                IconButton(
                  key: const Key('ficha-back'),
                  tooltip: 'Atrás',
                  onPressed: _back,
                  icon: const Icon(Icons.arrow_back_rounded),
                )
              else
                const SizedBox(width: 12),
              const SizedBox(width: 4),
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: TweenAnimationBuilder<double>(
                    tween: Tween(end: (_at + 1) / _steps.length),
                    duration: const Duration(milliseconds: 380),
                    curve: Curves.easeOutCubic,
                    builder: (_, v, _) => LinearProgressIndicator(
                      key: const Key('ficha-progress'),
                      value: v,
                      minHeight: 6,
                      color: b.fill,
                      backgroundColor: g.border.withValues(alpha: 0.6),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Text(
                '${_at + 1} de ${_steps.length}',
                style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: g.mutedForeground),
              ),
            ],
          ),
        ),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 22, 20, 20),
            children: [
              Eyebrow(_whoFor, dot: true),
              const SizedBox(height: 10),
              Text(step.title, style: RcFont.title(30, color: g.foreground)),
              if (step.hint != null) ...[const SizedBox(height: 8), Muted(step.hint!, size: 15.5)],
              const SizedBox(height: 22),
              for (final f in step.fields) ...[
                if (!single) ...[
                  Text(f.label, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: g.foreground)),
                  const SizedBox(height: 10),
                ],
                _field(f),
                if (_missing.contains(f.key))
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      f.kind == FieldKind.multi ? 'Elige al menos una.' : 'Elige una opción.',
                      key: Key('ficha-missing-${f.key}'),
                      style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: RcClaro.errorTexto),
                    ),
                  ),
                const SizedBox(height: 22),
              ],
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Text(
                    _error!,
                    key: const Key('ficha-error'),
                    textAlign: TextAlign.center,
                    style: TextStyle(fontWeight: FontWeight.w700, color: RcClaro.errorTexto),
                  ),
                ),
              BrandButton(
                key: const Key('ficha-next'),
                label: _at == _steps.length - 1 ? 'Listo' : 'Seguir',
                busy: _busy,
                onTap: _next,
              ),
              if (!widget.direct)
                TextButton(
                  key: const Key('ficha-later'),
                  onPressed: _busy ? null : _later,
                  style: TextButton.styleFrom(minimumSize: const Size(48, 44)),
                  child: Text('Ahora no', style: TextStyle(fontWeight: FontWeight.w800, color: g.mutedForeground)),
                ),
            ],
          ),
        ),
      ],
    );
  }

  /// Para quién es la ficha: su profesional (o su gym) y la IA, o solo la IA si va por su cuenta.
  String get _whoFor {
    if (widget.direct) return 'Para que la IA te conozca';
    final org = ref.read(sessionProvider).active?.org.name;
    return org == null ? 'Para que la IA te conozca' : 'Para que $org y la IA te conozcan';
  }

  /// Una sola pregunta de pocas opciones: tarjetas grandes, con su ícono y su detalle.
  bool _asCards(ProfileField f) => _step.fields.length == 1 && f.kind == FieldKind.single && f.options.length <= 6;

  Widget _field(ProfileField f) => switch (f.kind) {
    FieldKind.single when _asCards(f) => _cards(f),
    FieldKind.single => _options(f, multi: false),
    FieldKind.multi => _options(f, multi: true),
    FieldKind.number => _input(f, number: true),
    FieldKind.text when f.key == 'birthDate' => _date(f),
    FieldKind.text || FieldKind.chipsText => _input(f),
  };

  Widget _cards(ProfileField f) {
    final value = _answers[f.key];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final o in f.options) ...[
          _OptionCard(
            key: Key('opt-${f.key}-${o.value}'),
            label: o.label,
            hint: o.hint,
            icon: _optionIcons[o.value],
            selected: value == o.value,
            onTap: () {
              HapticFeedback.selectionClick();
              setState(() {
                _missing.remove(f.key);
                _answers[f.key] = o.value;
              });
            },
          ),
          const SizedBox(height: 10),
        ],
      ],
    );
  }

  Widget _options(ProfileField f, {required bool multi}) {
    final value = _answers[f.key];
    final chosen = multi ? <String>{...(value as List<String>? ?? const [])} : {if (value is String) value};
    // Las de salud son Sí/No: lado a lado; el resto, en píldoras que se acomodan.
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final o in f.options)
          Pill(
            key: Key('opt-${f.key}-${o.value}'),
            label: o.label,
            selected: chosen.contains(o.value),
            onTap: () {
              HapticFeedback.selectionClick();
              setState(() {
                _missing.remove(f.key);
                if (!multi) {
                  _answers[f.key] = o.value;
                  return;
                }
                // «Ninguna» excluye al resto (y al revés).
                final next = {...chosen};
                if (next.contains(o.value)) {
                  next.remove(o.value);
                } else if (o.value == 'ninguna') {
                  next
                    ..clear()
                    ..add(o.value);
                } else {
                  next
                    ..remove('ninguna')
                    ..add(o.value);
                }
                _answers[f.key] = next.toList();
              });
            },
          ),
      ],
    );
  }

  Widget _input(ProfileField f, {bool number = false}) {
    final g = context.brand.grays;
    return TextField(
      key: Key('input-${f.key}'),
      controller: _controller(f.key),
      keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
      inputFormatters: number ? [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))] : null,
      textCapitalization: TextCapitalization.sentences,
      maxLines: f.kind == FieldKind.text && !number ? null : 1,
      onChanged: (t) {
        final v = t.trim();
        setState(() {
          _missing.remove(f.key);
          _answers[f.key] = number ? num.tryParse(v.replaceAll(',', '.')) : (v.isEmpty ? null : v);
        });
      },
      decoration: InputDecoration(
        hintText: f.placeholder ?? (f.kind == FieldKind.chipsText ? 'Sepáralos con comas' : null),
        filled: true,
        fillColor: g.card,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: g.border)),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: g.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: context.brand.fill, width: 2),
        ),
      ),
    );
  }

  /// La fecha de nacimiento con el calendario (la API la quiere como AAAA-MM-DD).
  Widget _date(ProfileField f) {
    final g = context.brand.grays;
    final value = _answers[f.key] as String?;
    return Focus(
      focusNode: _dateFocus,
      child: Pressable(
        onTap: () async {
          // El foco pasa a la fecha: al cerrarse el calendario vuelve aquí y no al campo de antes (el
          // peso), que abriría otra vez el teclado encima de lo que sigue.
          _dateFocus.requestFocus();
          final now = DateTime.now();
          final picked = await showDatePicker(
            context: context,
            initialDate: DateTime.tryParse(value ?? '') ?? DateTime(now.year - 30),
            firstDate: DateTime(now.year - 100),
            lastDate: DateTime(now.year - 13, now.month, now.day),
            initialEntryMode: DatePickerEntryMode.input,
            helpText: f.label,
          );
          if (picked == null || !mounted) return;
          setState(() {
            _answers[f.key] =
                '${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
          });
        },
        child: Container(
          key: Key('input-${f.key}'),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
          decoration: BoxDecoration(
            color: g.card,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: g.border),
          ),
          child: Row(
            children: [
              Icon(Icons.cake_outlined, color: g.mutedForeground),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  value == null ? 'Elegir fecha' : _longDate(value),
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: value == null ? FontWeight.w500 : FontWeight.w700,
                    color: value == null ? g.mutedForeground : g.foreground,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _clearanceView() {
    final g = context.brand.grays;
    final health = _steps.where((s) => s.isHealth).firstOrNull;
    final said = [
      for (final f in health?.fields ?? const <ProfileField>[])
        if (_flags.contains(f.key.substring('parq.'.length))) f.label,
    ];
    return ListView(
      key: const Key('ficha-clearance'),
      padding: const EdgeInsets.fromLTRB(20, 36, 20, 20),
      children: [
        const Eyebrow('Tu salud primero', dot: true),
        const SizedBox(height: 10),
        Text('Antes de entrenar solo, consulta a un médico.', style: RcFont.title(30, color: g.foreground)),
        const SizedBox(height: 10),
        const Muted(
          'Respondiste «Sí» a algo que conviene revisar. Con su visto bueno, la IA arma tu plan cuidando eso.',
          size: 15.5,
        ),
        if (said.isNotEmpty) ...[
          const SizedBox(height: 18),
          Surface(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final s in said)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(Icons.info_outline_rounded, size: 20, color: context.brand.primary),
                        const SizedBox(width: 10),
                        Expanded(child: Text(s, style: const TextStyle(fontSize: 15, height: 1.35))),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 24),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: RcClaro.errorTexto)),
          ),
        BrandButton(
          key: const Key('clearance-attest'),
          label: 'Ya tengo su visto bueno',
          busy: _busy,
          onTap: _attest,
        ),
        const SizedBox(height: 10),
        BrandButton(
          key: const Key('clearance-later'),
          label: 'Lo consulto y vuelvo',
          secondary: true,
          onTap: _busy ? null : _finish,
        ),
      ],
    );
  }

  Widget _doneView() {
    final g = context.brand.grays;
    return Padding(
      key: const Key('ficha-done'),
      padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
      child: Column(
        children: [
          const Spacer(),
          Container(
            width: 88,
            height: 88,
            decoration: BoxDecoration(shape: BoxShape.circle, color: context.brand.fill),
            child: Icon(Icons.check_rounded, size: 48, color: context.brand.fillForeground),
          ),
          const SizedBox(height: 22),
          Text('Tu ficha está lista.', textAlign: TextAlign.center, style: RcFont.title(30, color: g.foreground)),
          const SizedBox(height: 8),
          Muted(
            widget.direct
                ? 'Con esto, la IA arma tu rutina y tu dieta.'
                : 'Tu profesional ya la ve y arma tu plan con esto.',
            size: 15.5,
            align: TextAlign.center,
          ),
          const Spacer(),
          SizedBox(
            width: double.infinity,
            child: BrandButton(key: const Key('ficha-finish'), label: 'Empezar', busy: _busy, onTap: _finish),
          ),
        ],
      ),
    );
  }
}

class _Failed extends StatelessWidget {
  const _Failed({required this.message, required this.onRetry});
  final String? message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Muted(message ?? 'No pudimos traer tus preguntas.', size: 16, align: TextAlign.center),
          const SizedBox(height: 14),
          BrandButton(key: const Key('ficha-retry'), label: 'Reintentar', secondary: true, onTap: onRetry),
        ],
      ),
    ),
  );
}

const _months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

String _longDate(String iso) {
  final d = DateTime.tryParse(iso);
  return d == null ? iso : '${d.day} de ${_months[d.month - 1]} de ${d.year}';
}

/// Íconos de las opciones que se muestran en tarjeta (objetivo y nivel).
const _optionIcons = <String, IconData>{
  'bajar_grasa': Icons.trending_down_rounded,
  'ganar_musculo': Icons.fitness_center_rounded,
  'energia': Icons.favorite_border_rounded,
  'rendimiento': Icons.track_changes_rounded,
  'rehabilitacion': Icons.healing_rounded,
  'mantener': Icons.balance_rounded,
  'principiante': Icons.signal_cellular_alt_1_bar_rounded,
  'intermedio': Icons.signal_cellular_alt_2_bar_rounded,
  'avanzado': Icons.signal_cellular_alt_rounded,
};

/// Una opción en tarjeta: la elegida lleva borde y su ícono en el color fuerte.
class _OptionCard extends StatelessWidget {
  const _OptionCard({super.key, required this.label, this.hint, this.icon, required this.selected, required this.onTap});
  final String label;
  final String? hint;
  final IconData? icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final b = context.brand;
    final g = b.grays;
    return Semantics(
      selected: selected,
      inMutuallyExclusiveGroup: true,
      button: true,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOut,
        decoration: BoxDecoration(
          color: g.card,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: selected ? g.foreground : g.border, width: selected ? 2.2 : 1.2),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: onTap,
            child: Padding(
              padding: EdgeInsets.fromLTRB(icon == null ? 18 : 14, 14, 16, 14),
              child: Row(
                children: [
                  if (icon != null) ...[
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 180),
                      width: 46,
                      height: 46,
                      decoration: BoxDecoration(
                        color: selected ? g.foreground : g.muted,
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Icon(icon, size: 24, color: selected ? g.card : g.foreground),
                    ),
                    const SizedBox(width: 14),
                  ],
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(label, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: g.foreground)),
                        if (hint != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text(hint!, style: TextStyle(fontSize: 14, height: 1.35, color: g.mutedForeground)),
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
    );
  }
}
