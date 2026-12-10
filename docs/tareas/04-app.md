# Tarea 04 — App del cliente (`apps/mobile`, Flutter, Android primero)

App para el rol `client` contra `docs/API.md`. Diseño: `docs/DESIGN.md` y prototipos `docs/prototipo/AppHoy.dc.html`, `AppEntreno.dc.html`, `AppFoto.dc.html` (ábrelos y léelos: son la referencia visual).

- **Herramientas**: esta máquina no tiene Flutter ni JDK. Instala Flutter estable en `C:\src\flutter` (git clone de la rama stable), JDK 17 (Temurin, por `winget install EclipseAdoptium.Temurin.17.JDK` o zip en `C:\src\jdk17`), y en el Android SDK existente (`%LOCALAPPDATA%\Android\Sdk`) los `cmdline-tools`, `build-tools` y `platforms` que pida `flutter doctor`. Acepta licencias. Deja anotado en `apps/mobile/README.md` cómo se preparó el entorno.
- Stack: Flutter 3 estable, Riverpod, go_router, dio (o http), flutter_secure_storage (token), image_picker + cámara, fl_chart, google_fonts (Manrope), intl (es_PE). Paquete `com.easygym.app`.
- Conexión: `API_URL` por `--dart-define` (por defecto `http://10.0.2.2:8787` en emulador). Login con Better Auth email+contraseña → token Bearer guardado seguro; cabecera `X-Org-Id` con la organización activa.
- Pantallas:
  - Entrar / crear cuenta / aceptar invitación (pegar enlace o código).
  - **Selector de organización** arriba (chip con logo y nombre); la marca (paleta y claro/oscuro) cambia con la organización.
  - **Hoy**: saludo, racha y semana, tarjeta del entrenamiento del día, anillo de calorías con macros vs meta, botón "Foto del plato", recordatorio de check-in.
  - **Entrenar**: elegir día de la rutina, sesión con progreso por ejercicio, series (peso/reps prellenados con la vez anterior, marcar hecha), récord, descanso con cuenta regresiva y vibración, nota del entrenador, ficha del ejercicio (instrucciones, músculos; "Demostración próximamente"), terminar sesión con resumen. Debe aguantar quedarse sin red a mitad (guarda local y sincroniza).
  - **Comer**: plan del día por comidas (intercambios y menú de ejemplo), registro manual (buscar alimento, gramos o porción), totales; **Foto del plato**: cámara/galería → subir → resultado con cajas sobre la foto, alternativas, porciones, confirmar/corregir → mensaje de Luna; "Modo demostración" si `provider == "simulado"`; tope diario.
  - **Progreso**: peso (gráfico), medidas, fotos por fecha, récords; nuevo **check-in** (peso, % grasa, medidas, hasta 3 fotos, nota) y ver comentario del equipo.
  - **Mensajes**: hilo con el equipo (refresco cada 15 s abierto) y botón WhatsApp si hay teléfono.
  - Perfil: nombre, teléfono, salir.
- Paleta: puerto a Dart de `packages/shared/src/brand-color.ts` (`brandPalette`) con **pruebas** que comparan con valores calculados por la versión TS (genera los casos con un script Node y guárdalos como fixture).
- Pruebas: unitarias (paleta, modelos JSON del contrato, repositorios con API simulada), widget tests de Hoy/Entrenar/Foto, y `integration_test` contra la API real con el seed demo (`lucia@demo.pe` / `demo1234`) cuando el supervisor avise que la API está en la rama base.
- Entregable verificable: `flutter analyze` limpio, `flutter test` verde, **`flutter build apk --debug`** generado; si hay emulador (`%LOCALAPPDATA%\Android\Sdk\emulator`, `system-images` existen), arráncalo y prueba la app con capturas en `apps/mobile/docs/capturas/`.

No toques `apps/api`, `apps/web` ni `packages/db`.
