# Marca de Rutina Club

Este es el manual de la marca de la plataforma. Es la identidad «Check», la que eligió el dueño. El libro visual está en `apps/brand/index.html`, y los archivos y tokens en `packages/brand`.

## La idea

La R de Rutina termina en un check: cada rutina, cumplida. El símbolo junta lo que hace la plataforma: el gym arma el plan (la R) y el cliente lo cumple (el check). Su personalidad tiene tres partes: energía de entrenamiento, confianza profesional y cercanía.

## Dónde va esta marca y dónde no

Rutina Club es una plataforma con marca blanca: cada gym aparece con su propio nombre, logo y color dentro del panel y de la app. Por eso la marca de la plataforma va **solo** donde habla Rutina Club:

- la web de venta (`rutinaclub.com`), los correos de la plataforma y las redes;
- el ícono de la app y la pantalla de entrada, antes de elegir un gym;
- el pie «Rutina Club» en el panel y en la pantalla de ajustes;
- el ícono de las notificaciones.

Dentro del panel y de la app, una vez elegido el gym, manda el color del gym (`brandPalette()` de `@easygym/shared`). La interfaz del producto mantiene Manrope y los grises de `docs/DESIGN.md`. La marca de la plataforma no reemplaza la del gym. Un gym que no eligió color usa el naranja de Rutina Club (`#ff5a1f`) como color de fábrica, con letra grafito sobre él, en el panel y en la app.

En el panel (`apps/web`), la marca de la plataforma está en:
- las pantallas de entrada: entrar, crear cuenta, contraseña, correo confirmado y crear organización, con la franja naranja, Bricolage Grotesque y Figtree. La invitación usa las mismas fuentes, pero la franja y el botón van con el color del gym;
- el logo en la cabecera del menú, el favicon y el manifiesto;
- el primario por defecto antes de elegir un gym, y los colores de estado;
- los correos de la plataforma (sin gym, o la organización eliminada): franja naranja con el logo sobre naranja, servido por el panel en `/marca/logo-horizontal-sobre-naranja-1200.png`, y botón naranja con letra blanca en negrita. Los correos de un gym llevan su logo y su color, y firman «con Rutina Club».

## Logo

| Pieza | Archivo | Uso |
|---|---|---|
| Horizontal | `svg/logo-horizontal.svg` | La versión principal: encabezados, firmas, documentos. |
| Vertical | `svg/logo-vertical.svg` | Espacios cuadrados o altos: portadas, perfiles, pantalla de entrada. |
| Símbolo | `svg/simbolo.svg` | Cuando el nombre ya se lee al lado o el espacio es chico: avatar, ícono, favicon. |
| Símbolo chico | `svg/simbolo-16.svg` | Solo a 24 px o menos (favicon de 16 px). Su trazo es más grueso y tiene esquinas rectas. |
| Logotipo solo | `svg/logotipo.svg` | Textos largos donde el símbolo ya aparece cerca. |

Cada pieza tiene cinco versiones de color:

| Sufijo | R y nombre | Check | Fondo |
|---|---|---|---|
| (ninguno) | grafito `#1D2026` | naranja `#FF5A1F` | claro |
| `-oscuro` | blanco | naranja `#FF6A33` | oscuro |
| `-sobre-naranja` | grafito | blanco | naranja de marca |
| `-negro` | negro | negro | una tinta, positivo |
| `-blanco` | blanco | blanco | una tinta, negativo |

Hay PNG con fondo transparente en `png/` a 600, 1200 y 2400 px de ancho, y el símbolo a 256, 512 y 1024 px.

### Construcción

- El símbolo está dibujado en una grilla de 48 × 48, con trazo de 7,5 y extremos redondos. La fuente única es `packages/brand/src/marca.mjs`.
- El pie de la R es el tramo corto del check. El tramo largo sube por fuera del arco de la R para que la R se lea completa a 16 px.
- El logotipo es Bricolage Grotesque en peso 800, tamaño óptico 96, con interletrado de −0,02 em. Está pasado a trazos (`src/logotipo.json`), así que no necesita la fuente instalada.
- En la versión horizontal, el símbolo mide 1,3 veces el alto de las mayúsculas y va centrado en ellas. La separación entre símbolo y nombre es de 0,36 mayúsculas.
- En la versión vertical, el símbolo mide 2,4 veces el alto de las mayúsculas. La separación es de 0,5 mayúsculas.

### Zona de protección

Alrededor del logo queda libre, como mínimo, **el alto de la R mayúscula del nombre** (la medida *R*) por los cuatro lados. En el símbolo solo, el margen mínimo es la mitad de su ancho. Nada entra en esa zona: ni texto, ni bordes, ni otros logos.

### Tamaño mínimo

| Pieza | Pantalla | Impreso |
|---|---|---|
| Horizontal | 96 px de ancho | 25 mm |
| Vertical | 56 px de ancho | 15 mm |
| Símbolo | 16 px (con `simbolo-16.svg` hasta 24 px) | 5 mm |

### No hacer

- Cambiar los colores, el grosor o el orden de la R y el check.
- Poner el check en blanco sobre un fondo claro, o en naranja sobre el naranja de marca.
- Escribir en grafito sobre el naranja de marca, o en blanco de peso normal: sobre el naranja va blanco en seminegrita (600) o negrita (700), ver «Letra sobre un color».
- Estirar, inclinar, rotar, añadir sombras, contornos o degradados.
- Rehacer el nombre con otra fuente o con otro interletrado.
- Usar el símbolo como viñeta, decoración repetida o marca de agua de fondo con más del 15 % de opacidad.
- Poner el logo sobre fotos con mucho detalle sin una capa de color debajo.

## Ícono de la app y favicons

- **Android adaptable** (`android/res/`): la capa de fondo es naranja `#FF5A1F`. La capa de frente lleva la R grafito y el check blanco, de 46 dp dentro del lienzo de 108 dp, así que el símbolo queda entero en la zona segura (un círculo de 66 dp). La capa monocroma, para los íconos temáticos de Android 13, usa el mismo dibujo en una sola tinta. También hay PNG heredados por densidad (mdpi a xxxhdpi, cuadrado y redondo), el ícono de notificación `ic_stat_rutina_club` y `play-store-512.png`. Para ver las capas sobre las máscaras más comunes: `android/vista-previa.png`.
- **Web** (`web/`):
  - `favicon.svg` usa el símbolo chico y cambia a blanco en modo oscuro.
  - `favicon.ico` trae 16, 32 y 48 px.
  - `apple-touch-icon.png` mide 180 px.
  - `icon-192.png`, `icon-512.png` e `icon-maskable-512.png` van con `site.webmanifest`.
  - `og-base.png` mide 1200 × 630 y es la base de las imágenes para compartir.

Para llevar el ícono a la app Flutter, copia `packages/brand/android/res/*` sobre `apps/mobile/android/app/src/main/res/`. Revisa que `AndroidManifest.xml` apunte a `@mipmap/ic_launcher` y a `@mipmap/ic_launcher_round`, y usa `@drawable/ic_stat_rutina_club` como ícono por defecto de FCM.

## Paleta

| Nombre | Hex | Para qué |
|---|---|---|
| Naranja Check | `#FF5A1F` | El color de la marca, en claro y en oscuro. Fondos de marca, botón principal (con letra blanca en negrita), el check. |
| Naranja claro | `#FF6A33` | Solo de paleta: no lleva letra encima (el blanco no llega a 3:1). |
| Naranja para texto | `#C2410C` | Enlaces, íconos y bordes naranjas sobre fondos claros (el naranja de marca no llega a 3:1 ahí). |
| Naranja para texto (oscuro) | `#FF8A5C` | Lo mismo, sobre fondos oscuros. |
| Grafito | `#1D2026` | La R, el texto principal, el texto sobre el amarillo y los colores claros. |
| Amarillo | `#FFC233` | Acento, poco y con intención: récords, logros y el anillo de foco en oscuro. Nunca para texto sobre claro. |

**Neutros:** 950 `#15171C`, 900 `#1D2026`, 800 `#2B2F37`, 700 `#3A3F4A`, 600 `#5B616E`, 500 `#7C828E`, 400 `#A3A9B5`, 300 `#C3C7CE`, 200 `#DADDE3`, 100 `#ECEEF1`, 50 `#F3F4F6`, 0 `#FFFFFF`. Tienen un tono apenas frío para acompañar al naranja sin ensuciarlo.

**Estados** (relleno y texto, en claro):

| Estado | Relleno | Texto |
|---|---|---|
| Listo | `#1F9D55` | `#157A41` |
| Aviso | `#E8A10C` | `#8A5A00` |
| Error | `#D92D20` | `#B42318` |
| Info | `#2F6FDE` | `#1F5BC4` |

En oscuro, los textos son: listo `#3DD68C`, aviso `#F5B83D`, error `#FF8A80` e info `#8DB6FF`.

**Colores con función:**

| Token | Claro | Oscuro |
|---|---|---|
| fondo | `#F3F4F6` | `#15171C` |
| superficie | `#FFFFFF` | `#1F232A` |
| superficie-2 | `#ECEEF1` | `#2B2F37` |
| borde | `#DADDE3` | `#3A3F4A` |
| texto | `#1D2026` | `#F2F3F5` |
| texto-suave | `#5B616E` | `#A3A9B5` |
| primario | `#FF5A1F` | `#FF5A1F` |
| primario-texto | `#C2410C` | `#FF8A5C` |
| sobre-primario | `#FFFFFF` | `#FFFFFF` |
| acento | `#FFC233` | `#FFC233` |
| foco | `#1D2026` | `#FFC233` |

Reglas de proporción:
- Grafito y neutros: la mayor parte.
- Naranja: el color que se recuerda, en bloques grandes o en una sola acción por pantalla.
- Amarillo: un toque.
- Nada de degradados naranja-violeta ni de naranjas con brillo.

### Letra sobre un color

Decisión del dueño (diciembre de 2026): sobre el naranja y cualquier color fuerte, la letra y los íconos van en **blanco**, no en grafito. La regla es una sola, en TS (`brandPalette` de `@easygym/shared`, `ON_FILL_CONTRAST`) y en Dart (`brandPalette` y `BrandColors` de la app), y vale para el color de la plataforma y para el de cada gym:

1. Blanco si el color da 3:1 o más con el blanco (AA para texto grande o en negrita y para componentes). El naranja `#FF5A1F` da 3,12:1: va con blanco y **sin oscurecerlo**.
2. Grafito solo si el blanco no llega a 3:1: el amarillo `#FFC233`, un celeste, una menta, el naranja claro `#FF6A33`.
3. Si ni el blanco ni el grafito llegan a 3:1, el color se oscurece apenas para la letra blanca.

La letra blanca sobre esos rellenos va en seminegrita (600) como mínimo; botones, franjas y CTA, en negrita (700). Nada encima del color la aclara: sin transparencias en la letra, sin brillos blancos en la malla de la app y con los tonos de la malla y los degradados que nunca quedan más claros de lo que la letra blanca aguanta. Al pasar el mouse o tocar, el naranja se oscurece (`#E64A12`). En la web los botones y CTA sobre naranja van a 18,66 px o más donde el diseño lo deja (texto grande de WCAG).

### Contraste (AA verificado)

El script `pnpm --filter @easygym/brand generar` calcula esta tabla y falla si un par baja del mínimo: 4,5:1 para texto; 3:1 para el anillo de foco y para la letra sobre el naranja, que va siempre en seminegrita o negrita. Los datos están en `packages/brand/tokens/contraste.json`.

| Modo | Texto o ícono | Sobre | Colores | Razón | Mínimo | Resultado |
|---|---|---|---|---|---|---|
| claro | Texto | Fondo | `#1D2026` sobre `#F3F4F6` | 14,83:1 | 4,5:1 | pasa |
| claro | Texto | Superficie | `#1D2026` sobre `#FFFFFF` | 16,32:1 | 4,5:1 | pasa |
| claro | Texto suave | Fondo | `#5B616E` sobre `#F3F4F6` | 5,65:1 | 4,5:1 | pasa |
| claro | Texto suave | Superficie | `#5B616E` sobre `#FFFFFF` | 6,21:1 | 4,5:1 | pasa |
| claro | Texto suave | Superficie 2 | `#5B616E` sobre `#ECEEF1` | 5,35:1 | 4,5:1 | pasa |
| claro | Naranja para texto | Fondo | `#C2410C` sobre `#F3F4F6` | 4,71:1 | 4,5:1 | pasa |
| claro | Naranja para texto | Superficie | `#C2410C` sobre `#FFFFFF` | 5,18:1 | 4,5:1 | pasa |
| claro | Texto sobre primario | Primario | `#FFFFFF` sobre `#FF5A1F` | 3,12:1 | 3:1 | pasa |
| claro | Texto sobre acento | Acento | `#1D2026` sobre `#FFC233` | 10,12:1 | 4,5:1 | pasa |
| claro | Listo (texto) | Superficie | `#157A41` sobre `#FFFFFF` | 5,40:1 | 4,5:1 | pasa |
| claro | Aviso (texto) | Superficie | `#8A5A00` sobre `#FFFFFF` | 5,93:1 | 4,5:1 | pasa |
| claro | Error (texto) | Superficie | `#B42318` sobre `#FFFFFF` | 6,57:1 | 4,5:1 | pasa |
| claro | Info (texto) | Superficie | `#1F5BC4` sobre `#FFFFFF` | 6,27:1 | 4,5:1 | pasa |
| claro | Foco | Fondo | `#1D2026` sobre `#F3F4F6` | 14,83:1 | 3:1 | pasa |
| claro | Foco | Superficie | `#1D2026` sobre `#FFFFFF` | 16,32:1 | 3:1 | pasa |
| oscuro | Texto | Fondo | `#F2F3F5` sobre `#15171C` | 16,15:1 | 4,5:1 | pasa |
| oscuro | Texto | Superficie | `#F2F3F5` sobre `#1F232A` | 14,20:1 | 4,5:1 | pasa |
| oscuro | Texto suave | Fondo | `#A3A9B5` sobre `#15171C` | 7,60:1 | 4,5:1 | pasa |
| oscuro | Texto suave | Superficie | `#A3A9B5` sobre `#1F232A` | 6,68:1 | 4,5:1 | pasa |
| oscuro | Texto suave | Superficie 2 | `#A3A9B5` sobre `#2B2F37` | 5,69:1 | 4,5:1 | pasa |
| oscuro | Naranja para texto | Fondo | `#FF8A5C` sobre `#15171C` | 7,72:1 | 4,5:1 | pasa |
| oscuro | Naranja para texto | Superficie | `#FF8A5C` sobre `#1F232A` | 6,79:1 | 4,5:1 | pasa |
| oscuro | Texto sobre primario | Primario | `#FFFFFF` sobre `#FF5A1F` | 3,12:1 | 3:1 | pasa |
| oscuro | Texto sobre acento | Acento | `#15171C` sobre `#FFC233` | 11,11:1 | 4,5:1 | pasa |
| oscuro | Listo (texto) | Superficie | `#3DD68C` sobre `#1F232A` | 8,40:1 | 4,5:1 | pasa |
| oscuro | Aviso (texto) | Superficie | `#F5B83D` sobre `#1F232A` | 8,86:1 | 4,5:1 | pasa |
| oscuro | Error (texto) | Superficie | `#FF8A80` sobre `#1F232A` | 6,91:1 | 4,5:1 | pasa |
| oscuro | Info (texto) | Superficie | `#8DB6FF` sobre `#1F232A` | 7,71:1 | 4,5:1 | pasa |
| oscuro | Foco | Fondo | `#FFC233` sobre `#15171C` | 11,11:1 | 3:1 | pasa |
| oscuro | Foco | Superficie | `#FFC233` sobre `#1F232A` | 9,77:1 | 3:1 | pasa |

Pares que **no** se usan: grafito sobre el naranja de marca (decisión del dueño), blanco de peso normal sobre el naranja, blanco sobre el naranja claro (2,8:1), naranja de marca como texto o ícono sobre el fondo claro (2,8:1) y amarillo como texto sobre claro (1,6:1 sobre blanco).

## Tipografía

Las dos fuentes son libres (SIL Open Font License). Están en `packages/brand/fonts`, en woff2 variable con latín y latín extendido, junto con sus licencias.

- **Bricolage Grotesque**, para títulos. Es una grotesca con carácter y tamaño óptico: en grande se aprieta y gana energía; en chico se abre y se lee bien. Pesos 700 y 800.
- **Figtree**, para el texto. Es una geométrica amable y muy legible en pantalla y en Android. Pesos 400, 500, 600 y 700.

Escala de tercera mayor (1,25) sobre 16 px:

| Token | px | Uso |
|---|---|---|
| `6xl` | 76 | Titular de portada (web, escritorio) |
| `5xl` | 61 | Titular de portada (tableta) |
| `4xl` | 49 | Titular de sección grande |
| `3xl` | 39 | Titular de sección, titular de portada en móvil |
| `2xl` | 31 | Subtítulo grande |
| `xl` | 25 | Título de tarjeta |
| `lg` | 20 | Entrada de texto destacada |
| `md` | 18 | Texto de introducción |
| `base` | 16 | Texto |
| `sm` | 14 | Notas, etiquetas |
| `xs` | 12 | Texto legal |

- Los títulos van en Bricolage 800 desde 39 px y en 700 por debajo. El interletrado es −0,035 em desde 39 px y −0,02 em entre 20 y 31 px. El interlineado es 1,05 en titulares y 1,2 en subtítulos.
- El texto va en Figtree 400, con interlineado de 1,5 y líneas de 75 caracteres como máximo. Los botones van en Figtree 600.
- Todo se escribe en tipo oración. No hay etiquetas en mayúsculas con interletrado abierto.

Para la web: `@fontsource-variable/bricolage-grotesque` y `@fontsource-variable/figtree`, o los archivos de `packages/brand/fonts`.

## Voz y tono

Hablamos como un buen entrenador que además sabe de negocios: **claro, cercano y directo**. Usamos español neutro de Latinoamérica y tuteamos («tú»; nunca «vos» ni «usted»). Usamos frases cortas, verbos concretos y cifras reales.

- **Claro.** Decimos qué hace y para quién, sin rodeos ni jerga.
- **Cercano.** Le hablamos a una persona, no a un mercado. Celebramos lo que logra el cliente, no a nosotros.
- **Directo.** Una idea por frase. El botón dice lo que pasa al tocarlo.
- **Con energía, sin gritar.** Los signos de exclamación van con cuidado, como mucho uno por pantalla y nunca en un error.
- **Honesto.** Nada de cifras, clientes ni testimonios inventados. Si algo no existe todavía, no se promete.

| Sí | No |
|---|---|
| Crea la app de tu gym. | Revoluciona tu negocio fitness con nuestra solución integral. |
| Tus clientes ven su rutina de hoy al abrir la app. | Experiencia de usuario optimizada para maximizar el engagement. |
| Pide una demo por WhatsApp. | Contáctenos para mayor información. |
| Torso 2, cumplido. | ¡¡Felicitaciones!! ¡Has completado exitosamente tu sesión! |
| El plan lo acordamos contigo. | Precios imbatibles, ¡aprovecha ya! |
| No pudimos guardar la serie. Revisa tu conexión y vuelve a intentarlo. | Ups, algo salió mal 😅 |
| Las calorías salen de las Tablas Peruanas de Composición de Alimentos. | Nuestra IA de última generación calcula todo por ti. |
| Invita a tus clientes con un enlace. | Onboarding de usuarios finales vía link. |
| Karla te escribió. | Tienes una nueva notificación. |
| Funciona en Android. | Disponible en todas las plataformas. |

**Palabras prohibidas:** revolucionar, disruptivo, solución integral, sinergia, potenciar al máximo, de última generación, líder del mercado, el mejor, único en el mundo, engagement, onboarding, *fitness journey*, *bro*, «sin excusas», «no pain no gain», «cuerpo de verano», «quemar grasa», «perfecto», «increíble», «mágico», «Ups», «¡Lo sentimos!» y cualquier palabra en inglés que tenga una en español de uso común.

**Sobre el cuerpo:** hablamos de progreso, constancia y salud. No hablamos de culpa, de «arreglar» el cuerpo ni de antes y después con burla.

## Fotografía e ilustración

**Fotografía**
- Gente real entrenando en gimnasios y estudios de Latinoamérica: el gym de barrio, el estudio chico, la sala de pesas a las 7 de la mañana.
- Luz natural o la luz real del lugar. Sin filtros fuertes, sin humo y sin luces de colores de estudio.
- Momentos, no poses: la serie a mitad de camino, el entrenador que corrige una postura, el cliente que revisa su rutina en el teléfono, el plato de almuerzo de verdad.
- Cuerpos y edades diversos, y ropa de entrenar común. Ni torsos aceitados ni sonrisas a cámara con pesas en alto.
- Sin logos ni marcas visibles (ropa, máquinas, botellas, teléfonos). Si una foto los tiene, se recorta o se descarta.
- Encuadres amplios, con aire para poner texto, y primeros planos de manos, agarres y anotaciones.
- Con fotos libres (Unsplash, Pexels), se guardan el autor, el enlace y la licencia en el archivo de créditos del proyecto. Las fotos de gente real de un gym cliente necesitan su permiso por escrito.

**Producto**
- Mostramos capturas reales del panel y de la app, grandes y legibles, en marcos simples de teléfono o navegador. No se inventan pantallas.

**Ilustración**
- No usamos ilustración de personajes, mascotas, siluetas musculosas ni íconos de pesas.
- Si hace falta un recurso gráfico, sale del símbolo: el trazo redondo de 7,5, el check y los bloques de color planos naranja, grafito y amarillo.
- Íconos de interfaz: Lucide, con trazo de 2 px y extremos redondos, en grafito o en el color de texto.

## Archivos y tokens

`packages/brand` (`@easygym/brand`):

| Carpeta | Qué hay |
|---|---|
| `svg/` | Logo horizontal y vertical, símbolo, símbolo chico y logotipo, en todas las versiones de color |
| `png/` | Las mismas piezas en PNG transparente |
| `web/` | favicon.svg, favicon.ico, apple-touch-icon, íconos 192/512, maskable, site.webmanifest, og-base.png |
| `android/` | Ícono adaptable (frente, fondo y monocromo), PNG heredados, ícono de notificación, ícono de Play |
| `fonts/` | Bricolage Grotesque y Figtree en woff2, con sus licencias OFL |
| `tokens/` | `tokens.css` (variables `--rc-*`, claro, oscuro y `prefers-color-scheme`), `tokens.ts`, `tokens.json`, `contraste.json` |
| `dart/` | `rutina_club_marca.dart`: `RcColor`, `RcNeutro`, `RcClaro`, `RcOscuro`, `RcTipo` y `RcRadio` para Flutter |

Para regenerar todo: `pnpm --filter @easygym/brand generar` (necesita Google Chrome). El logotipo a trazos se rehace con `python packages/brand/scripts/logotipo.py <BricolageGrotesque[opsz,wdth,wght].ttf>`; necesita `fonttools` y `uharfbuzz`.
