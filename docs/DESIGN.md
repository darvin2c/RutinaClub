# Rutina Club — guía de diseño

## Panel web (`apps/web`) = estándar visual de sallca

Copiar el criterio de sallca (`darvin2c/sallca`: `shared/packages/ui/src/styles/globals.css`, `components.json`, `shared/packages/ui-patterns/src/{app-shell,page-shell,page-header}.tsx`, ADR `docs/decisions/0162-el-color-de-la-marca-de-la-clinica.md`). Se pueden leer con `gh api repos/darvin2c/sallca/contents/<ruta> --jq .content | base64 -d`.

- shadcn/ui estilo `base-nova`, baseColor `neutral`, iconos `lucide-react`, Tailwind 4.
- Fuente **Manrope Variable** (`@fontsource-variable/manrope`) para todo el panel, también títulos. Las pantallas de entrada (abajo) van con las fuentes de la marca.
- Grises sin tono (no siguen la marca): canvas `#f8f8f8`, background/card `#ffffff`, foreground `#181818`, secondary/accent `#ededed`, muted `#f4f4f4`, muted-foreground `#545454`, border `#e7e7e7`, input `#d4d4d4`, input-border `#868686`. Radio `0.875rem`.
- Estados fijos, con los textos de la marca (`packages/brand/tokens`): success `#157A41` sobre `#e3f5ea` (4,8:1); warning `#8A5A00` sobre `#fdf3df` (5,4:1); danger `#B42318` sobre `#fdeaea` (5,7:1). En oscuro: `#3DD68C`, `#F5B83D` y `#FF8A80`.
- Modo oscuro: background `#111111`, card `#1e1e1e`, secondary `#303030`.
- Sidebar **blanco** de 216 px (shadcn Sidebar), ítem activo en gris `#ededed` con peso medio, iconos 16 px. Contenido con `p-4 sm:p-6` sobre canvas.
- PageHeader: h1 17 px negrita (`md:text-2xl`, `tracking-tight`), subtítulo `text-sm` gris, acción principal a la derecha.
- **Color de marca**: `brandPalette()` de `@easygym/shared` (copia exacta de sallca). Variables CSS `--primary`, `--primary-fill`, `--primary-fill-foreground`, `--primary-fill-hover`, `--primary-soft`, `--primary-soft-foreground` puestas en `:root` según la organización activa (claro y `.dark`).
- **Sin gym elegido manda la plataforma**: el primario por defecto de `:root` es el naranja Check (relleno `#FF5A1F` con letra blanca en negrita, enlaces `#C2410C`; en oscuro el mismo relleno y letra, con enlaces `#FF8A5C`), y el foco es grafito (amarillo `#FFC233` en oscuro). Un gym que no eligió color también va en el naranja de Rutina Club (`DEFAULT_BRAND_COLOR`, `#ff5a1f`), y con letra blanca sobre él: `brandPalette()` deja exacto el color, con letra blanca si da 3:1 y grafito solo si el blanco no llega (un color claro); solo oscurece el que no llega con ninguna (docs/MARCA.md, «Letra sobre un color»).
- **Pantallas de entrada** (`AuthLayout`: entrar, crear cuenta, olvidé y nueva contraseña, correo confirmado, crear organización, invitación): la marca a sangre en una franja (a la izquierda en escritorio; arriba en el teléfono, con la hoja del formulario que sube sobre ella), títulos en Bricolage Grotesque y texto en Figtree, neutros de la marca (`.marca-plataforma`). Sin gym, la franja es naranja con el logo, «Cada rutina, cumplida.» y el check dibujándose, en blanco y en negrita, y el formulario usa el naranja aunque quede puesta la paleta de un gym (`.colores-plataforma`). En la invitación, la franja y el botón toman el color del gym, con quién invita y la firma «con Rutina Club» en una tinta.
- **Logo**: `RutinaClubLogo` (`components/brand/rutina-club-logo.tsx`, trazos de `packages/brand`) en la cabecera del menú y en las franjas. Favicon, íconos y manifiesto son copias de `packages/brand/web` (un test revisa que sigan iguales).
- **"El color es para actuar, no para lo que se repite"**: marca solo en botón principal, ítem seleccionado, foco y enlaces de acción. Nombres en tinta, iniciales en gris, filas repetidas sin color fuerte. Barras de datos en `#0891b2` (no la marca).
- Textos en español de Perú, cortos y llanos ("Invitar cliente", "Guardar", "Volver al de fábrica"). Sin jerga técnica para el usuario.

Prototipo de referencia (lienzo): https://claude.ai/artifact/6k9iFQouvVA3WZ4JdqnYv3 — panel (`Main`) y pantallas de la app (`AppHoy`, `AppEntreno`, `AppFoto`). Las fuentes HTML del lienzo están copiadas en `docs/prototipo/`.

## App del cliente (`apps/mobile`, Flutter)

- Material 3, fuente Manrope (`google_fonts` o asset), mismos grises y estados que el panel.
- Paleta de marca: puerto a Dart de `brandPalette` (`lib/core/brand/brand_palette.dart`) con pruebas que comparan contra casos calculados con la versión TS (`packages/shared`). La API ya devuelve `brand.palette`/`brand.paletteDark`; el puerto se usa para no depender de la red al pintar.
- `brand.appTheme` decide claro/oscuro para toda la app de esa organización.
- Mismo principio de color: marca en botón principal, selección, anillo de calorías, barra de progreso del entrenamiento; no en listas repetidas.
- Pantallas guía del prototipo: Hoy (racha, semana, tarjeta del entrenamiento del día, anillo de calorías y macros, botón "Foto del plato", check-in), Entrenamiento (progreso por ejercicio, series con peso/reps y check, récord, descanso con cuenta regresiva, nota del entrenador), Foto del plato (foto, cajas de detección, alternativas, porción, confirmar).
