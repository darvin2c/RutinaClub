# Rutina Club — app del cliente (Flutter, Android)

App para el rol `client` contra la API de `docs/API.md`. Diseño: `docs/DESIGN.md` y los prototipos de `docs/prototipo/`.

## Qué tiene

- **Entrada** (`lib/ui/auth/entry.dart`): malla de la marca con la hoja que sube. Bienvenida → *Tengo una invitación*, *Entrar* (con *Olvidé mi contraseña*: pide el enlace por correo; la contraseña nueva se elige en el panel web) y *Crear cuenta*; despedida al eliminar la cuenta. Token Bearer de Better Auth guardado en `flutter_secure_storage`.
- **Invitación primero**: el enlace del correo (`https://app.rutinaclub.com/invitacion/<id>` o `rutinaclub://invitacion/<id>`) abre la app con la marca de quien invita, quién te invita y un solo botón *Unirme*; después pide solo nombre y contraseña (el correo ya viene) o, si ya tiene cuenta, la contraseña. Sin enlace se pega el enlace o el código. Al entrar, el logo vuela a la cabecera de Hoy.
- **Selector de organización** arriba (logo o iniciales y nombre). La marca (`brandPalette`) y el modo claro/oscuro (`brand.appTheme`) cambian con la organización activa; cada pedido lleva `X-Org-Id`.
- **Hoy**: saludo, racha, semana, entrenamiento del día, anillo de calorías con macros contra la meta, "Foto del plato", recordatorio de check-in.
- **Entreno**: elegir día, sesión con progreso por ejercicio, series con peso/reps prellenados con la vez anterior, récord, descanso con cuenta regresiva y vibración, nota del entrenador, ficha del ejercicio ("Demostración próximamente"), resumen al terminar. **Aguanta quedarse sin red**: cada cambio se guarda en el teléfono (`WorkoutStore`) y se envía cuando vuelve la conexión (incluso si se empezó o terminó sin red).
- **Comer**: plan del día por comidas (intercambios y menú de ejemplo), registro manual (buscar alimento, porción o gramos), totales. **Foto del plato**: cámara/galería → resultado con cajas sobre la foto, alternativas, "Buscar otro", porciones → confirmar → mensaje de Luna. "Modo demostración" si `provider == "simulado"`; tope diario (429) con el mensaje de la API.
- **Progreso**: peso (gráfico), medidas, fotos por fecha, récords; nuevo check-in (peso, % grasa, medidas, hasta 3 fotos, nota) y comentario del equipo.
- **Mensajes**: hilo con el equipo, refresco cada 15 s mientras está abierto, botón de WhatsApp si el entrenador/nutricionista tiene teléfono.
- **Perfil**: nombre, teléfono, salir.
- Sin red, la app abre con lo último guardado (`/api/me` y el plan).

## Estructura

```
lib/
  core/brand/brand_palette.dart   puerto a Dart de packages/shared/src/brand-color.ts
  core/theme/app_theme.dart       grises fijos, estados y colores de la marca (ThemeExtension)
  core/api/api_client.dart        dio + Bearer + X-Org-Id, errores {error:{code,message}}
  models/                         tipos del contrato (fromJson a mano)
  data/repositories.dart          un repositorio por área de la API
  data/workout_sync.dart          sesión de entrenamiento local y sincronización
  state/                          Riverpod: servicios, sesión, datos
  ui/                             pantallas
test/
  fixtures/api/*.json             respuestas reales de la API (seed demo) para los modelos
  fixtures/brand_palette_cases.json  casos de la paleta calculados con la versión TS
integration_test/app_test.dart    punta a punta contra la API real
integration_test/perf_test.dart   tiempos por cuadro en profile (ver docs/ux/rendimiento.md)
tool/gen_palette_fixture.mjs      genera los casos de la paleta (node tool/gen_palette_fixture.mjs)
```

## Comandos

```sh
flutter pub get
flutter analyze
flutter test                              # unitarias + widget tests (sin red)
flutter build apk --debug                 # build/app/outputs/flutter-apk/app-debug.apk
flutter run --dart-define=API_URL=http://10.0.2.2:8787
flutter test integration_test/app_test.dart --dart-define=API_URL=http://10.0.2.2:8787   # con la API y el seed demo
flutter build apk --release --target-platform android-arm64   # 20,8 MB
flutter drive --profile --no-dds --driver=test_driver/perf_driver.dart --target=integration_test/perf_test.dart \
  --dart-define=API_URL=http://10.0.2.2:8787   # tiempos por cuadro (docs/ux/rendimiento.md)
```

`API_URL` por defecto es `http://10.0.2.2:8787` (la máquina vista desde el emulador). El tráfico `http` solo está permitido en debug/profile (`android/app/src/debug/AndroidManifest.xml`). Los archivos privados (`/api/files/…`) se piden siempre a `API_URL` con el token, aunque la API los devuelva con otro host.

Para la prueba punta a punta: en la raíz, `pnpm db:migrate && pnpm db:seed --demo && pnpm --filter @easygym/api dev`, emulador abierto y luego el comando de arriba. Usuario: `lucia@demo.pe` / `demo1234` (cliente en Gym Titan y Coach Karla). La prueba deja en la demo una sesión de entrenamiento, una comida por foto y un mensaje.

## Enlaces de invitación (App Links)

`AndroidManifest.xml` abre `https://app.rutinaclub.com/invitacion/*` con `autoVerify` y el esquema `rutinaclub://invitacion/<id>`. Android verifica el dominio con `apps/web/public/.well-known/assetlinks.json` (servido en `https://app.rutinaclub.com/.well-known/assetlinks.json`), que hoy lleva la huella SHA-256 de la **llave de depuración**. **Antes de publicar la app**: reemplazarla (o agregar al lado) la huella de la llave de release (`keytool -list -v -keystore <release.jks> -alias <alias>`, o la de "App signing key" en Play Console si firma Google). Probar con `adb shell pm verify-app-links --re-verify com.rutinaclub.app` y `adb shell pm get-app-links com.rutinaclub.app`. Sin verificar, el enlace `https` igual ofrece abrir la app; el esquema propio no depende de la verificación.

## Marca de Rutina Club en la app

La app lleva la marca de la plataforma (identidad «Check», `docs/MARCA.md`) solo donde habla Rutina Club. Dentro de un gym manda el color del gym.

- **Ícono, splash y avisos.** Los íconos de `android/app/src/main/res/` (adaptable, redondo, monocromo y `ic_stat_rutina_club`) se copian de `packages/brand/android/res/`. El splash usa el naranja `#FF5A1F` con el símbolo sobre naranja. Android 12+ lo dibuja desde `ic_launcher_foreground`, y la versión anterior desde `splash_logo.png`, del mismo tamaño. El tinte de los avisos es el naranja para íconos (`#C2410C`, o `#FF8A5C` en oscuro).
- **Sin gym:** la carga, la entrada y la cuenta sin organización usan `Brand.rutinaClub`. Ese modo sigue el claro u oscuro del teléfono y tiene:
  - letra blanca en negrita sobre el naranja (nunca grafito), sin brillos ni transparencias que la bajen de 3:1;
  - bloques planos;
  - títulos en Bricolage Grotesque y texto en Figtree (`assets/fonts`, OFL).
- **Con gym:** colores del gym, Manrope y su modo.
- **El logo** se dibuja en Flutter, sin imágenes (`lib/ui/brand/`). El símbolo sale de sus trazos, y el nombre del trazo de `packages/brand/src/logotipo.json` (`rc_logotipo.dart`). El pie de Mi cuenta lleva el logo horizontal y la versión.
- **Tokens:** `lib/core/brand/rutina_club_marca.dart` es copia de `packages/brand/dart/`. Si la marca cambia, vuelve a copiarlo junto con los íconos. Las fuentes se pasan de woff2 a ttf con fontTools.

## Cómo se preparó el entorno (Windows 11, sin Android Studio)

1. **Flutter estable** en `C:\src\flutter`: `git clone --depth 1 -b stable https://github.com/flutter/flutter.git C:\src\flutter` (Flutter 3.50.2, Dart 3.14.2). Material viene ahora en el paquete `material_ui` (`import 'package:material_ui/material_ui.dart'`).
   - Problema encontrado: `flutter_tools` fallaba en bucle al crear su snapshot porque existe `%LOCALAPPDATA%\Google\AndroidStudio2026.2.2` sin el archivo `.home` (Flutter convierte el error de lectura en un `ToolExit` que no atrapa). Se parchó localmente `packages/flutter_tools/lib/src/android/android_studio.dart` (`on FileSystemException` → `on Exception`). Otra salida es crear ese `.home` con la ruta de Android Studio.
2. **JDK 17** (Temurin) en `C:\src\jdk17`, desde el zip de `api.adoptium.net` (sin admin).
3. **Android SDK** existente en `%LOCALAPPDATA%\Android\Sdk`: se agregaron `cmdline-tools;latest` (zip de `commandlinetools-win`), `platforms;android-35`, `platforms;android-36`, `build-tools;35.0.0` y `build-tools;36.0.0` con `sdkmanager`, y se aceptaron las licencias (`flutter doctor --android-licenses`).
4. `flutter config --android-sdk %LOCALAPPDATA%\Android\Sdk --jdk-dir C:\src\jdk17 --no-analytics`; `flutter doctor` sin problemas.
5. El primer `flutter build apk --debug` instaló solo el **NDK r28c** y **CMake 3.22.1** (los pide el plugin de Android) y tardó unos 6 minutos; los siguientes tardan menos de uno.
6. Emulador: el AVD existente `Reparto` (Android 35, x86_64): `%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe -avd Reparto`.

La fuente es **Manrope** variable como asset (`assets/fonts`, licencia OFL) en vez de `google_fonts`, para que funcione sin red y en las pruebas.
