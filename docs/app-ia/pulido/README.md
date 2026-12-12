# Pulido UX de la app

`recorrido-a.mp4`: el recorrido del directo en el emulador (Hoy, catálogo, perfil, contratar), con la API local.

`antes-despues/`: cada pantalla con el antes (commit d39b42a) a la izquierda y el después a la derecha,
en tres condiciones:

- `-412`: 412 dp, letra normal (un teléfono común).
- `-360-130`: 360 dp con la letra del sistema al 130 % (el caso estrecho).
- `-412-oscuro`: 412 dp, tema oscuro.

Salen de `apps/mobile/test/capturas_test.dart` con las fuentes reales:

```
flutter test --dart-define=CAPTURAS=true test/capturas_test.dart   # escribe en build/capturas
```

Las pruebas que cuidan el pulido: `test/pulido_test.dart` (sin desbordes a 360 dp/130 % y a 412 dp;
ningún botón sin toque para TalkBack) y `test/pulido_fuentes_test.dart` (tres profesionales por
pantalla a 412 dp). `flutter test --dart-define=PULIDO=true` corre toda la suite a 360 dp con la
letra al 130 %.
