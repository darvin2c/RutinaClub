# Rediseño de experiencia — primer entregable: Hoy y Sesión

Grabado en el emulador (Pixel, 1080×2340, Android 15) con la app en modo **profile**, contra la API real con el seed demo (`lucia@demo.pe`). Toques visibles activados para que se vea cada gesto.

| Archivo | Qué muestra |
| --- | --- |
| `01-hoy.mp4` (35 s) | Arranque con la marca → esqueleto → entrada escalonada de Hoy; scroll con parallax de la tarjeta héroe; anillo de calorías y macros que crecen; selector de organización en hoja de vidrio; cambio a **Coach Karla** (marca rosada, fondo oscuro) con la paleta interpolando; estado "Aún sin dieta"; vuelta a **Gym Titan**. |
| `02-sesion.mp4` (60 s) | La malla de la tarjeta vuela (Hero) a la cabecera de la sesión; serie 1 completada **deslizando**; descanso a pantalla completa con anillo que respira; serie 2 con 15 kg completada **manteniendo el ✓** → **récord**: confeti, aviso dorado y vibración fuerte; +15 s; avance automático al siguiente ejercicio; hoja "¿Terminar la sesión?"; resumen con medalla, números que ruedan y récord; al volver, Hoy ya muestra el día siguiente y el día marcado. |
| `capturas/` | 12 cuadros clave de los dos videos (claro y oscuro, dos marcas). |

## Qué cambió

**Lenguaje común (`lib/ui/fx/`)**: resortes (`SpringSimulation`) en vez de curvas lineales, entradas escalonadas de 55 ms, `Pressable` (escala con resorte + háptica), malla viva de la marca (`BrandMesh`), halo de fondo, odómetro (`RollingNumber`, cifras tabulares), anillo con degradado cónico y punta brillante (`GlowRing`), llama de racha que crece con los días, confeti propio, esqueletos con brillo y la **hoja de vidrio** (`showGlassSheet`, fondo desenfocado, sube con resorte, sobre la barra flotante). Respeta "reducir movimiento".

**Hoy**: saludo con fecha y racha (llama), semana con el día actual en degradado y puntos de entrenado que rebotan, tarjeta héroe con parallax y Hero hacia la sesión, anillo de calorías + barras de macros, estado propio cuando no hay dieta, check-in. Barra inferior flotante con desenfoque e indicador con resorte. El cambio de organización interpola toda la paleta (claro ↔ oscuro incluido).

**Sesión**: cabecera con la malla, progreso en anillo y segmentos por ejercicio; récord previo arriba del nombre (pasa a "Nuevo récord 15 kg" al batirlo, sin mover nada); series como tarjetas que se completan deslizando o manteniendo el ✓ (anillo que se llena, check que se dibuja, háptica); descanso a pantalla completa (vidrio oscuro, anillo que respira "inhala/exhala", cuenta regresiva grande, lo que sigue, +15 s y Saltar; vibra en los últimos 3 s y al terminar); récord con confeti y aviso; resumen celebratorio.

## Fallos encontrados y corregidos al revisar en el emulador

- La hoja de organizaciones quedaba **debajo** de la barra flotante (tapaba "Aceptar otra invitación").
- Mancha oscura al inicio del anillo (la tapa redonda tomaba el último color del degradado).
- El aviso "Sin conexión" **parpadeaba con red** en cada serie (se mostraba mientras el envío iba en camino); ahora solo si el envío falló.
- Al terminar, Hoy **no se actualizaba** (seguía proponiendo el mismo día): la sesión sale con `go` y nunca se refrescaba el plan. Ahora sí, con prueba.
- "Atrás" durante el descanso sacaba de la sesión; ahora cierra el descanso.
- Al batir el récord, la etiqueta crecía y empujaba el título a 3 líneas (salto de diseño).
- Nombres de ejercicio cortados con "…"; campo de peso que seguía con foco tras completar; pista del gesto repetida en cada ejercicio; "Anterior –" sin dato (ahora "Primera vez"); resumen con un tercio de pantalla vacía; confirmación con el diálogo Material por defecto; spinners solos al arrancar y al cargar la sesión.

## Pruebas

`flutter analyze` limpio; `flutter test`: 262 pruebas verdes (se agregaron: atrás en el descanso, refresco del plan al terminar, etiqueta de récord nuevo).

## Correcciones tras la primera revisión del dueño (8 fallos)

Video `03-correcciones.mp4` (62 s, mismo emulador, modo profile, API real con el seed demo) y cuadros en `capturas/correcciones/`. Solo muestra lo corregido:

| # | Fallo | Corrección |
| --- | --- | --- |
| 1 | Una línea tachaba "Jalón al pecho" sin estar hecho | Era la barra de gestos del sistema dibujada sobre el contenido. La lista de la sesión se desvanece al llegar al borde inferior (`BottomFade`) y su relleno inferior usa el inset real del sistema (`viewPadding`; dentro de la sesión `padding` llegaba en 0): al final, "Terminar sesión" queda por encima de la barra. |
| 2 | Transición Hero con textos fantasma superpuestos | Un fondo liso tapa Hoy al empezar, la malla vuela sola y el contenido de la sesión entra recién al aterrizar. El título de la sesión viaja con la malla y aparece mientras aterriza (antes quedaba un instante la malla sola y luego el título de golpe). La etiqueta de récord ya no aparece tarde empujando todo: tiene su lugar desde el inicio (hueso que brilla mientras llega, "Aún sin récord" si no hay). |
| 3 | Dígitos del contador de descanso superpuestos | Reloj nuevo (`TickingNumber`): cada cifra en su ventana recortada y solo se mueve la que cambia, un paso (la cuenta regresiva cae desde arriba; con +15 s sube). Prueba en `test/fx_test.dart`. |
| 4 | Pantalla de descanso pobre | Fondo degradado oscuro teñido con la marca sobre la sesión desenfocada, anillo que respira con halo, tarjeta "Sigue" con miniatura, nombre grande y la carga, y resumen de la sesión (series, volumen, minutos). |
| 5 | Filas de series planas | La serie actual va destacada (borde de la marca, sombra, números grandes); las hechas se comprimen a una línea "12.5 kg × 10" con su ✓; las futuras van atenuadas. |
| 6 | Aviso de récord tapado por el confeti | El aviso va por encima del confeti; el confeti cae sobre la sesión y el descanso, detrás del aviso. |
| 7 | Splash nativo e ícono de Flutter | Ícono adaptativo con el degradado de easyGym y la pesa (y monocromo para íconos temáticos); splash nativo (Android 12+ y anteriores, claro y oscuro) con el mismo logo, en el mismo lugar y tamaño que la pantalla de arranque de la app, y sin el fundido del sistema: el paso no se nota. |
| 8 | Contenido cortado bajo la barra flotante | Degradado inferior hacia el fondo detrás de la barra, opaco desde su mitad: lo que pasa por detrás se desvanece en vez de verse cortado. |

`flutter analyze` limpio; `flutter test`: 263 pruebas verdes.

## Bloque 1 — Comer y Foto del plato

Video `04-comer-foto.mp4` (81 s, emulador, modo profile, API real con el seed demo y **Jev + Luna reales** para la foto). Cuadros en `capturas/comer/`.

| Momento | Qué se ve |
| --- | --- |
| Comer | Título grande con el plan; tarjeta del día con el anillo de kcal (degradado cónico, se llena con resorte) y macros que crecen; "Foto del plato" y "Agregar"; indicaciones de la nutricionista; comidas del plan con su hora, la que toca **ahora** destacada, intercambios con su cantidad en burbuja ("1 Frutas", no "1 frutas") y lo registrado con una **dona de macros** (o la miniatura de la foto si vino de una foto). Borrar deslizando. |
| Agregar | Hoja de vidrio con resorte que se acomoda sobre el teclado. Antes de escribir, **sugerencias de un toque**; resultados con dona de macros, "PLATO" y kcal/100 g; del buscador a la cantidad con **eje compartido** (sin cruce de contenidos); comida y porción en píldoras; cantidad con ± y números que ruedan; al registrar, **aviso de vidrio** que baja con resorte y el anillo rueda a la cifra nueva. |
| Foto del plato | Visor oscuro con esquinas que respiran y la comida a elegir; galería o cámara; **escaneo** con barrido de luz sobre rejilla de puntos y mensajes que cambian; **cajas que se dibujan** una tras otra con su etiqueta y confianza; la **hoja del resultado sube con resorte**; alternativas, "Buscar otro" y porciones; kcal y macros que **ruedan** al cambiar la porción; registrado con check que se traza, confeti, el mensaje de **Luna** y cómo va el día. |
| Oscuro | Coach Karla (rosado, fondo oscuro) sin dieta: plato vacío animado y comidas por defecto. |

Fallos encontrados y corregidos al revisar en el emulador:

- Etiquetas de las cajas cortadas ("Arroz · 9…"): se medían con otra fuente; ahora con la real.
- Chip "📷 4" sin explicación arriba de la foto: quitado (abajo ya dice "Te quedan 4 fotos hoy").
- Pasarse de la meta no se notaba (la vuelta extra del anillo iba en el mismo azul): la vuelta extra y la macro pasada van en **ámbar**, igual que el chip "pasaste … kcal".
- Buscador → cantidad y el título de la hoja se veían **encimados** a mitad de la transición; la etapa "Mirando tu plato…" quedaba sobre el resultado; los mensajes del escaneo y el nombre del plato también se cruzaban. Nuevo `Swap` (eje compartido / fundido sin cruce) para todos.
- El aviso era la barra negra de Material: ahora píldora de vidrio con resorte (error en rojo con vibración distinta), se descarta deslizando.
- "100 g (100 g)" en las porciones; título "Palta" centrado y los de dos líneas a la izquierda; botón que volvía a "Registrar" mientras la hoja bajaba; "Cena" sola a la izquierda en el visor (ahora centrado).

`flutter analyze` limpio; `flutter test`: 266 pruebas verdes (nueva: Comer — intercambios, sugerencia, porción sin gramos repetidos, registrar y aviso que se va solo).

### Correcciones del bloque 1 tras la revisión del supervisor

Video `05-comer-correcciones.mp4` y cuadros en `capturas/comer/correcciones/`.

| # | Fallo | Corrección |
| --- | --- | --- |
| 1 | Etiquetas "Carne" y "Camote o yuca" encimadas; la caja del arroz salía por abajo | Alto de la etiqueta medido con la fuente real y margen al chocar (baja a la siguiente fila libre); cada caja recortada al borde de la foto. |
| 2 | En el resultado la foto se cortaba arriba bajo la barra | La foto es una cabecera fija que **se achica entera** (con sus esquinas) al subir el resultado; las etiquetas se apagan al achicarse para no amontonarse; el fondo de la franja es el mismo de la pantalla, así lo que sube por detrás no se ve. |
| 3 | "Déficit 1600 kcal" se leía como "te faltan 1600" | "Dieta déficit · meta 1.600 kcal al día" (si el nombre ya trae las kcal, no se repiten). |
| 4 | Sugerencias grises a mitad de su entrada | Brotan con escala y rebote (`PopIn`), sin fundido: nunca se ven apagadas. |

`flutter test`: 267 verdes.

## Bloque 2 — Progreso y check-in

Video `06-progreso-checkin.mp4` (Gym Titan claro → check-in real contra la API → Coach Karla oscuro) y cuadros en `capturas/progreso/`.

**Progreso**
- **Peso**: cifra grande que rueda (`RollingNumber`), píldora del cambio desde el inicio y curva propia (`fx/trend_chart.dart`): monotónica, se dibuja con degradado de la marca, los puntos brotan cuando la línea los alcanza y el último late. Al **deslizar el dedo** por la curva aparece una guía punteada con burbuja, la cifra grande y la fecha muestran ese punto, y vibra en cada punto. Dos check-ins el mismo día cuentan como uno (el último).
- **Cifras**: check-ins, récords y % de grasa.
- **Medidas**: barras "al inicio" contra "ahora" que crecen; cada medida usa su último valor conocido (un check-in sin cadera no la borra).
- **Fotos**: comparador antes/ahora con divisor arrastrable (vibra al cruzar el centro) y visor a pantalla completa con Hero, zoom y arrastrar hacia abajo para cerrar. La demo no trae fotos de progreso; está cubierto por prueba de widget.
- **Récords**: ordenados por fecha, los 3 primeros con medalla de la marca, "Nuevo" solo en los de la última sesión, "Ver los 13" despliega con tamaño animado.
- **Check-ins**: línea de tiempo con "En revisión"/"Revisado" y el comentario del coach en burbuja con sus iniciales. Fechas amables ("Hoy", "Ayer", "Martes 8 dic").
- Sin ningún dato: un solo estado vacío con su botón, no tarjetas con ceros.

**Check-in** (`progress/checkin_screen.dart`)
- Peso con **regla deslizable** (`fx/ruler_picker.dart`): arrastre con inercia, se asienta con resorte en 0,1 kg y vibra en cada medio kilo y cada kilo. También se puede tocar la cifra y escribirla; la regla va sola hasta lo escrito sin reescribirlo.
- Arranca en el último peso **en gris**: solo se envía si lo tocas. Debajo, "+0.8 kg desde la última vez".
- Medidas en rejilla con la anterior como pista gris; solo aceptan hasta 3 cifras y un decimal.
- Hasta 3 fotos (cámara o galería, hoja de vidrio), que brotan al agregarse; nota libre.
- Sin nada escrito avisa sin llamar a la API; al enviar, aviso y vuelta a Progreso, que se refresca.
- Salir con algo escrito (flecha o "atrás" del sistema) pregunta "¿Descartar el check-in?". Tocar fuera de un campo cierra el teclado.

**Fallos encontrados al revisarlo en el emulador y corregidos**: "kg" separado de la cifra (el campo reservaba ancho); la regla reescribía el número mientras iba hacia lo escrito; "73.26." se aceptaba en medidas; el "atrás" descartaba el formulario sin preguntar; medidas en "–" tras un check-in parcial; dos puntos del mismo día en la curva; en el primer check-in la pista decía "0.0" con la regla en 70; desbordes en pantallas de 360 px (cifra del peso, fecha de récords).

`flutter test`: 274 verdes (Progreso con recorrido de la curva, récords y check-ins; comparador y visor de fotos; check-in vacío y con peso que envía solo lo tocado; descartar; medidas; fechas).

### Correcciones del bloque 2 tras la revisión del supervisor

| # | Fallo | Corrección |
| --- | --- | --- |
| 1 | Mientras las cifras ruedan, cada dígito a distinta altura ("27.9", "73.8") y el punto desfasado | Todas las cifras giran **la misma distancia** (una vuelta al aparecer, un paso al cambiar), con la misma duración y curva sin rebote: en cada cuadro comparten altura y línea base; el punto queda fijo. |
| 2 | Bajo el primer punto de la curva se veía una columna rellena antes de la línea | El relleno se aclara hacia la punta (sin borde vertical) y gana opacidad a medida que se traza; al terminar queda completo. |

## Bloque 3 — Mensajes

Video `07-mensajes.mp4` (Gym Titan claro contra la API real, con la entrenadora respondiendo desde la API en paralelo → Coach Karla oscuro) y cuadros en `capturas/mensajes/`.

- **En vivo (SSE)**: `GET /api/threads/:id/stream` con reconexión sola (1 s → 15 s, o lo que pida el servidor con `retry:`) y `Last-Event-ID` para no perder nada (`state/thread_live.dart`, lector en `core/api/sse.dart`). Si el flujo se cae, la pantalla pide lo nuevo cada 15 s hasta que vuelva; tras 2 s sin conexión aparece "Reconectando…" (no al irse a segundo plano: ahí se corta a propósito y al volver se pone al día).
- **Visto**: ✓ enviado, ✓✓ con "Visto" bajo el último mío que el equipo leyó; cambia en vivo con el evento `read`. Al estar al final del hilo y con la app visible se marca leído.
- **Burbujas**: agrupadas por persona (menos de 5 min), colita en la última, avatar con iniciales y nombre al inicio del grupo, separadores "Hoy / Ayer / Martes 8 dic". Las nuevas entran con resorte desde su esquina y vibran al llegar.
- **Fotos**: hasta 3 por mensaje (cámara o galería), miniaturas que brotan en el compositor y se quitan; en el hilo, cuadrícula de 1–3 que abre el visor a pantalla completa (Hero, zoom, arrastrar para cerrar).
- **Envío optimista**: el mensaje aparece al instante ("Enviando…"); si falla queda "No se envió · Toca para reintentar" con hoja Reintentar / Eliminar.
- **Historial**: páginas de 40 al subir (`X-Next-Cursor`); arriba, "Aquí empieza tu conversación".
- **Volver al final** (`07b-mensajes-volver-al-final.mp4`, capturas 11–12): al subir aparece una franja propia entre la lista y el compositor (la lista se acorta lo mismo: nunca tapa burbujas) con un solo control de vidrio, la flecha ↓; si llega algo mientras lees, ese mismo control se estira con resorte y pasa al degradado de la marca: "1 nuevo ↓", "2 nuevos ↓". El texto entra con fundido a la par del estiramiento. Al tocarlo baja al final y la franja se va entera (alto y fundido) conservando su texto; el contador vuelve a cero recién al llegar abajo.
- **Compositor** de vidrio con adjuntar, campo de hasta 5 líneas y botón que se enciende al haber texto o fotos. WhatsApp del equipo en la cabecera.
- **Vacío**: anillo con ícono y sugerencias que llenan el campo; **carga**: burbujas de esqueleto.

**Fallos encontrados al revisarlo y corregidos**: el SSE moría al abrir (dio entrega `Stream<Uint8List>` y el decodificador esperaba `List<int>`; los mensajes llegaban solo por el sondeo); el teclado se reabría al cerrar el visor de fotos (el foco volvía al campo); "Reconectando…" salía al abrir la galería; recuadro verde de Android en toda la ventana tras usar teclas (resaltado de foco por defecto, desactivado en el tema: Flutter dibuja su propio foco); avatares del equipo demasiado encimados; en la revisión del supervisor, la flecha y la píldora flotaban sobre el texto de las burbujas y eran dos controles distintos (ahora uno solo en su propia franja); y al tocarla la píldora quedaba un instante azul y vacía, porque el texto se borraba antes de que terminara de irse (prueba de regresión que revisa los cuadros tras el toque).

`flutter test`: 280 verdes (lector SSE con bytes partidos y acentos; hilo en vivo con "Visto"; envío fallido y reintento; vacío con sugerencias; control de volver al final: uno solo, en su franja bajo la lista y sobre el compositor, que pasa de flecha a "1 nuevo").

## Bloque 4 — Entrar, crear cuenta e invitación

Video `08-entrar-invitacion.mp4` (API real, sin sesión) y cuadros en `capturas/entrar/`: Entrar con validación y error del servidor → Crear cuenta con medidor de la clave → invitación de **Coach Karla** pegada del portapapeles (la pantalla entera pasa a su marca oscura) → cuenta creada y directo a su Hoy. Segunda parte: cuenta nueva sin invitación ("sin gym") → pega la invitación de **Gym Titan** → "Unirme" con confeti → Hoy.

- **Marca que continúa**: el bloque de easyGym que respira en la carga vuela (Hero) hasta Entrar. Fondo con halo de la marca, títulos grandes y contenido en cascada como en Hoy.
- **Campos propios**: ícono que se enciende con el foco, borde de la marca con halo, ojo para la contraseña, error bajo el campo que entra deslizándose. Se valida en el teléfono (correo vacío, mal escrito, clave corta) antes de llamar al servidor; si el servidor dice que no, el formulario se sacude y vibra.
- **Crear cuenta**: medidor de la clave en 4 tramos con resorte ("Muy corta: faltan 5" → "Aceptable" → "Buena" → "Fuerte"). Si el correo ya tiene cuenta, el aviso trae "Entrar", que lleva a Entrar con el correo puesto.
- **Invitación**: pegar con un toque (solo se lee el portapapeles si hay texto, para no disparar el aviso de Android en vano), o escribir el código. Al encontrarla, toda la pantalla toma la **marca de quien invita** (claro u oscuro), con una tarjeta de la organización: su degradado, avatar, tipo, el correo invitado y "Vence en N días". Estados claros: ya aceptada, vencida, anulada, para el equipo (panel web), o para otro correo que el de la sesión.
- **Entrar o crear cuenta desde la invitación** sigue con esa marca y acepta la invitación **antes** de abrir la sesión: se entra directo a la organización, sin pasar por "sin gym". Si la invitación no sirve con esa cuenta, el error sale ahí y la sesión no queda a medias.
- **Con sesión**: "Unirme a Gym Titan" → el avatar se vuelve ✓, confeti con los colores de la marca, "¡Ya eres parte de Gym Titan!" y abre Hoy.
- **Sin gym** (cuenta sin organización): saludo, los 3 pasos con el correo con el que deben invitarte, "Tengo una invitación", "Actualizar" y "Salir".

**Fallos encontrados al revisarlo y corregidos**:
- La API traduce los errores de cuentas y manda el código original en `reason`. La app no lo leía, así que "ya hay una cuenta" no ofrecía Entrar.
- Al volver a Entrar desde "ya hay una cuenta", el correo no se copiaba, porque go_router reutilizaba la pantalla.
- **TalkBack** leía la tarjeta de la invitación entera como un solo botón. `BrandButton` no declaraba nodo propio; ahora sí, y eso arregla todos los botones de la app.
- **TalkBack** veía toda la pantalla como un botón "Volver" por el toque para cerrar el teclado. Pasaba también en el check-in.
- Los anillos de la cabecera de la tarjeta se pintaban sobre el cuerpo.
- "Vence en 8 días" para una invitación de 7: se contaba en UTC.
- Las dos opciones de Entrar tenían alturas distintas.
- Un aviso de éxito (✓) salía para "no hay nada copiado".

`flutter test`: 287 verdes (validación en el campo; medidor y correo ya usado con atajo; invitación → crear cuenta → aceptar antes de la sesión, sin pasar por "sin gym"; invitación ajena sin sesión a medias; aceptar con sesión con celebración y el botón como nodo propio para TalkBack; invitación vencida).

### Bloque 4 — correcciones tras la revisión

Video `08b-entrar-correcciones.mp4` y capturas `entrar/13–14`:
- **Sin cuadros vacíos entre pantallas**: Entrar, Crear cuenta e Invitación usan una transición propia. La nueva pantalla entra deslizándose sobre la anterior, que sigue a la vista y se corre un poco; antes se apagaba y quedaba solo la flecha atrás. La cascada de entrada queda solo para Entrar, que llega desde la carga.
- **Hoy nace con la marca de quien invita**: mientras se ve una invitación, toda la app toma su marca, no solo esa pantalla. Por eso, al crear cuenta y unirse a Coach Karla, el primer cuadro de Hoy (y sus esqueletos) ya sale oscuro, sin pasar por el tema claro. Una prueba lo comprueba en el primer cuadro.
- **Sin "🔥 0 días"**: la píldora de racha aparece desde el primer día entrenado.
- **Primer paso para quien recién llega**: si aún no hay check-ins, Hoy abre con una tarjeta destacada "Registra tu punto de partida" → "Hacer mi primer check-in", que reemplaza al aviso pequeño del check-in semanal.

## Bloque 5 — Mi cuenta

Video `09-mi-cuenta.mp4` (API real, marca oscura de Coach Karla) y cuadros en `capturas/cuenta/`; las capturas 14–16 son la marca clara de Gym Titan. Lo que muestra:
1. Desde Hoy, el avatar vuela (Hero) a Mi cuenta.
2. Foto nueva desde la galería, con su aviso.
3. "Confirma tu correo" con reenvío del enlace.
4. Celular guardado con el ✓ del teclado.
5. Sesiones abiertas: se cierra una (Chrome) y después las demás.
6. Cambiar contraseña: la actual mala sale en su campo; bien escrita, cierra las otras sesiones.
7. Eliminar cuenta: contraseña mala, confirmación en rojo, la cuenta se elimina y vuelve a Entrar con el aviso.

En el video, el paso de eliminar es de otra cuenta de prueba (Camila): la de Julia ya tenía la contraseña cambiada y se eliminó fuera de cámara en un ensayo. En la galería del emulador había otras fotos (platos), así que se cortaron del video los segundos del selector de Android.

- **Encabezado**:
  - Foto grande con anillo de la marca, nombre, correo e insignia "Verificado" o "Sin confirmar".
  - Tocar la foto abre una hoja con Tomar foto, Galería y, si ya hay foto, Quitar.
  - Mientras sube, la foto se oscurece con un anillo de carga.
  - Sin foto, se ven las iniciales sobre el degradado de la marca.
  - La misma foto aparece en el botón de Hoy.
- **Correo sin confirmar**: una tarjeta explica para qué sirve confirmarlo y reenvía el enlace. Pasa a "Enviado. Revisa tu bandeja…". Los límites de la API (3 por hora) salen como aviso.
- **Tus datos**:
  - Nombre y celular con los campos de Entrar.
  - El celular se valida igual que en la API (números, espacios, + al inicio; 6 a 15 dígitos) y explica para qué es (WhatsApp con el entrenador).
  - "Guardar cambios" aparece solo cuando algo cambió. El ✓ del teclado también guarda.
- **Cambiar contraseña**:
  - Pide la actual y la nueva, con el medidor de Crear cuenta.
  - "Cerrar las demás sesiones" viene activado; la app guarda el token nuevo y este teléfono sigue abierto.
  - Si la actual está mal, el error sale en su campo y el formulario se sacude.
- **Sesiones abiertas**:
  - Cada sesión con su dispositivo reconocido: "Pixel 7 · App en Android 14", "Chrome · Panel web en Windows", "Safari · Panel web en iPhone".
  - La de este teléfono va destacada con "Este teléfono".
  - "Activa hace 5 min" o "ayer".
  - "Cerrar" en cada una se pliega con animación; "Cerrar las N demás" pide confirmar; al final queda "Tu cuenta solo está abierta en este teléfono".
  - Para reconocerla, la app manda `User-Agent: easyGym/<versión> (Android <versión>; <modelo>)`.
- **Cerrar sesión** pide confirmar.
- **Eliminar cuenta**:
  - Dice qué se borra (nombre, correo, celular, foto, fotos del cuerpo, comidas y mensajes, el acceso) y qué queda con el equipo sin tu nombre ("Cuenta eliminada"; el correo queda libre).
  - Pide la contraseña y confirma con una hoja roja.
  - Avisos de la API: contraseña mala en su campo. Si la persona es dueña de una organización, dice cuál ("Eres dueño de Gym Titan…") y que la pase o la elimine desde el panel.
  - Al terminar vuelve a Entrar con "Tu cuenta se eliminó".

**API** (con pruebas en `apps/api/test/accounts.test.ts` y en `docs/API.md`). Para la foto no había nada:
- `PUT /api/me/photo` la recorta cuadrada a 512 px JPEG y reemplaza la anterior. `DELETE /api/me/photo` la quita.
- `GET /api/avatars/:userId/:file` la sirve solo a la persona y a quien comparte organización con ella.
- La foto se borra al eliminar la cuenta.
- No hizo falta migración: la foto no va en `files`, que es por organización.
- También se documentan `list-sessions`, `revoke-session` y `revoke-other-sessions`.

**Detalles encontrados al probarlo**:
- El modelo del emulador salía como "Google sdk_gphone64…"; ahora dice "Emulador de Android".
- La hoja de la foto prometía que el equipo la ve "en sus listas y mensajes", pero el panel y los mensajes aún no muestran fotos. Ahora dice quién puede verla.
- "Queda en tu gym" no servía para entrenadores; ahora dice "Queda con tu equipo".
- Una prueba de invitación dependía de la hora: fallaba después de las 22:00.

`flutter test`: 296 verdes (7 nuevas de Mi cuenta y 2 de reconocer dispositivos y "hace cuánto"). API: 59 verdes.

## Bloque 6 — Avisos y organizaciones

Video `10-avisos.mp4` (56 s, API real, Lucía: Gym Titan claro y Coach Karla oscuro) y cuadros en `capturas/avisos/`. Los avisos los generó la API de verdad: Karla le escribe a Lucía y guarda su rutina. Lo que muestra:
1. La campana de Hoy con 2 sin leer. En Avisos, la tarjeta para activar los avisos; el diálogo de Android aparece solo al tocar "Activar avisos". Al aceptarlo, la app registra el token en la API y avisa "Listo, te avisaremos".
2. "Tu rutina cambió" es de Coach Karla: al tocarlo, la app pasa a esa organización (la paleta se interpola a oscuro) y abre Entreno.
3. Con la app abierta llega un mensaje de Gym Titan: la tarjeta baja desde arriba. Al tocarla vuelve a Gym Titan y abre Mensajes.
4. Llega uno de Coach Karla y se va solo. El selector de organizaciones dice "1 aviso nuevo" en Coach Karla, con su color.
5. "Marcar leídos" y los ajustes: interruptores por tipo de aviso y recordatorios con su hora. El selector de hora y el día del check-in están en las capturas 15–16, en Coach Karla.

- **Campana**:
  - Junto a la foto en la barra de arriba, con el número de sin leer (99+ como mucho).
  - Al llegar uno, el número aparece con resorte y la campana se mueve.
  - TalkBack lee "Avisos, 2 sin leer".
- **Bandeja**:
  - Avisos de todas las organizaciones, agrupados por Hoy, Ayer, Esta semana y Antes.
  - Los sin leer llevan el ícono con el degradado de la marca, el fondo teñido y un punto. Con más de una organización dice de cuál es cada uno.
  - Se jala para recargar, carga más al bajar y tiene esqueleto y estado vacío ("Nada por ahora").
- **Tocar un aviso**:
  - Lo marca leído, cambia a su organización si hace falta y abre su pantalla.
  - Mensaje → Mensajes; rutina, dieta o recordatorio de entrenar o de comer → Entreno o Comer; check-in revisado → Progreso; recordatorio del check-in → el check-in, encima de Progreso.
  - La membresía se queda en la bandeja: el aviso ya lo dice todo.
  - Si el aviso cambió el plan o revisó un check-in, eso se recarga antes de mostrarlo.
- **En vivo** (`/api/notifications/stream`):
  - Con la app abierta, cada aviso sube el número y muestra la tarjeta. No sale si ya estás viendo esa pantalla de esa organización, ni si la API lo dio por visto.
  - La conexión se rehace sola; al volver a la app se recuenta.
  - Abrir el hilo de Mensajes da por vistos sus avisos de mensaje.
- **Push del sistema (FCM)**:
  - Firebase (`google-services.json` del proyecto `easygym-bbe90`), canal **"avisos"** creado por la app (importancia alta) e ícono monocromo de la pesa.
  - El permiso de Android 13+ **nunca se pide al abrir la app**. Se pide:
    - desde la tarjeta de Avisos;
    - en los ajustes;
    - una sola vez después de mandar un mensaje ("¿Te avisamos cuando te respondan?");
    - una sola vez después de enviar el check-in ("¿Te avisamos cuando lo revisen?").
  - Si Android ya no deja preguntar, la tarjeta lleva directo a los ajustes de notificaciones de la app.
  - Con el permiso, la app registra el token (`POST /api/devices`) y lo renueva si cambia. Al cerrar sesión lo borra (`DELETE /api/devices/:token`), así el teléfono deja de recibir avisos de esa cuenta.
  - Tocar el aviso del sistema abre la misma pantalla, también con la app cerrada (espera a que cargue la sesión).
  - Sin `google-services.json` la app compila y funciona igual, sin push del sistema: el plugin de Gradle solo se aplica si está el archivo.
- **Ajustes de avisos**:
  - "Avisos en el teléfono", qué se avisa (Mensajes, Check-ins, Rutina y dieta, Membresía) y los recordatorios: Entrenar y Comidas con su hora, Check-in semanal con día y hora.
  - Cada cambio se guarda al momento. Si falla, vuelve como estaba y lo dice. Sin push, el resto se ve apagado.
- **Organizaciones**: el selector muestra cuántos avisos nuevos tiene cada una. Al abrir un aviso de otra, la app cambia sola con la transición de color.

**Correcciones del bloque 5** (pedidas al revisar `09-mi-cuenta.mp4`):
- Los avisos de vidrio ("Foto guardada", "Datos guardados", etc.) se leían encima del título de la barra. Ahora cada aviso va en su propia franja: el fondo de la pantalla, opaco, tapa la barra y se funde hacia abajo, y la píldora es opaca. Se ve en la captura 04 ("Listo, te avisaremos"). La tarjeta de los avisos en vivo sigue la misma regla.
- En Eliminar cuenta, la ayuda dice "Escribe la contraseña de lucia@demo.pe." (captura 14).
- En Sesiones abiertas, el nombre del dispositivo usa hasta dos líneas antes de cortar ("Emulador de Android", captura 13).

**Pendiente de probar**: un push real con la app cerrada. La API no tiene `FCM_SERVICE_ACCOUNT_JSON`, así que por ahora escribe en su log `[push sin FCM] dmjSTBbjQhmi… · Karla Mendoza te escribió: …`. Ya se comprobó que el teléfono queda registrado con su token. Cuando el dueño ponga la clave en `.env`, solo falta reiniciar la API y mandar un mensaje.

`flutter test`: 309 verdes (13 nuevas de avisos en `test/notifications_test.dart`).

## Bloque 7 — Ficha del ejercicio (sin 3D)

Video `11-ficha-ejercicio.mp4` (39 s, API real) y cuadros en `capturas/ficha/`. Se abre desde Entreno en Gym Titan (claro). Luego, con el selector, se pasa a Coach Karla (oscuro), se empieza el Día A y se abre "Cómo se hace" desde la sesión.

El dueño canceló las demostraciones 3D: la ficha no tiene reproductor ni hueco. Si `demo3d` llega (o llega null), simplemente no hay sección de video. El botón de la sesión ya no usa el ícono de "play".

- **Cabecera** con la malla viva de la marca:
  - "Músculos que trabajas": el principal en blanco con su rayo ("Cuádriceps · principal") y los secundarios en vidrio.
  - El nombre grande, el equipo y el nivel con tres barritas.
- **Tu plan**: series, reps, descanso y peso de la rutina. El descanso se escribe igual en la sesión: "90 s", "2 min", "2:30 min".
- **Tu mejor marca** (`/api/exercises/:id/history`): "40 kg × 8 · ayer". Sin marca o sin red no se muestra nada.
- **Nota del entrenador** (la `notes` del ejercicio en la rutina), firmada con su nombre: "Nota de Karla".
- **Cómo se hace**: pasos numerados con el degradado de la marca y una línea que los une.
- **Consejos** y **Errores comunes**:
  - La API los trae juntos en `tips`; los que piden no hacer algo ("No arquees…", "…no dejes que…", "Evita…") van a Errores comunes con su ícono en rojo.
  - Hay pruebas de cómo se separan.
- La hoja se abre sobre la barra flotante de las pestañas, se arrastra hasta pantalla completa y entra en cascada.

`flutter test`: 311 verdes.

## Recorrido final

Video `12-recorrido.mp4` (2:03, API real, cuenta demo de Lucía) y cuadros en `capturas/recorrido/` (01–14). Recorre la app en dos marcas y los dos temas:

- **Gym Titan, fondo claro:**
  - Entrar; Hoy con su scroll.
  - Sesión retomada: una serie con el gesto de mantener y otra deslizándola; descanso a pantalla completa y saltarlo.
  - Ficha del ejercicio; vuelta a Hoy con "Continuar entrenamiento".
  - Comer, Progreso, Mensajes, Avisos y Mi cuenta.
- **Coach Karla, fondo oscuro:** cambio de organización desde el selector, con la paleta interpolada. Luego Hoy, Entreno, Comer, Progreso y Mensajes.

Se recortaron tres pausas de 4–6 s, mientras se esperaba entre pasos.

## Pulido tras la revisión del recorrido

Video `13-pulido.mp4` (76 s, API real). Primero Lucía en Gym Titan cambia de pestaña. Luego Sofía elimina su cuenta. Al final Karla, con foto de perfil, lee y escribe a Lucía.

- **Cambiar de pestaña sin cuadros vacíos** (desde la barra o al tocar un aviso). Antes la pestaña que se dejaba desaparecía en el acto y la nueva entraba desde cero, con su cascada. Por eso quedaba un cuadro con solo la cabecera y la barra (en `10-avisos.mp4`, de Mensajes a Hoy). Ahora va como Entrar:
  - La nueva pestaña pone su fondo opaco desde el primer cuadro, así que tapa entera a la anterior: nunca se ven dos textos encimados. Solo su contenido aparece, ya armado, de 35 % a 100 % y con un leve ascenso (300 ms). La primera versión dejaba ver la anterior a través de la nueva, y la revisión encontró fantasmas de Entreno → Hoy en `13-pulido.mp4`.
  - Video `13b-pestanas.mp4` (53 s, 30 fps): los 20 cambios entre las cinco pestañas, en los dos sentidos, y tres entradas desde avisos. Momentos: 2.0 Hoy→Entreno · 3.5 Entreno→Hoy · 5.0 Hoy→Comer · 6.5 Comer→Hoy · 8.0 Hoy→Progreso · 9.5 Progreso→Hoy · 11.0 Hoy→Mensajes · 12.5 Mensajes→Entreno · 13.9 Entreno→Comer · 15.4 Comer→Entreno · 17.0 Entreno→Progreso · 18.4 Progreso→Entreno · 20.0 Entreno→Mensajes · 21.4 Mensajes→Comer · 22.9 Comer→Progreso · 24.4 Progreso→Comer · 25.9 Comer→Mensajes · 27.4 Mensajes→Progreso · 28.9 Progreso→Mensajes · 30.4 Mensajes→Hoy · 36.0 aviso en Mensajes→Entreno · 42.4 aviso en Comer→Mensajes · 48.9 aviso en Progreso→Entreno.
  - Revisado cuadro a cuadro, con una medida automática sobre todos los cuadros: los píxeles donde la pestaña que sale tenía texto oscuro y la que entra es clara no quedan oscuros en ningún cuadro de la transición. Lo único que la medida marcó en los avisos es la propia tarjeta del aviso al irse.
  - Lo que se arma mientras entra ya está en su lugar: la transición es su entrada. La cascada queda para cuando se abre la app.
  - Los márgenes de cada pestaña van con ella, así la que sale no salta.
  - En `13-pulido.mp4` (grabado antes del fondo opaco): Mensajes → Hoy → Mensajes → Hoy → Progreso → Mensajes. Después llega "Tu rutina cambió" con Mensajes abierto y, al tocarlo, se abre Entreno.
- **Sin esqueleto al volver**:
  - Mensajes muestra al instante el hilo de la vez anterior y lo pone al día por debajo. Se guarda en memoria y se borra al cambiar de cuenta.
  - Cuando un esqueleto sí da paso al contenido, lo hace con un fundido cruzado hacia el contenido ya armado, nunca pasando por vacío.
- **"Tu cuenta se eliminó" con su franja propia**:
  - En Entrar el contenido baja lo que ocupa el aviso y sube cuando se va. Antes el aviso tapaba la mitad del logo.
  - El aviso toma los colores de Entrar, no los de la organización que se deja.
- **Fotos de perfil en Mensajes y Avisos** (la API ya las trae en autores, quienes leyeron, el evento `read` y la persona del aviso). Quien no tiene foto sale con sus iniciales.
  - Mensajes: la cara de quien escribe junto a sus burbujas y en la cabecera. El equipo llega sin foto, así que se toma de lo que trae el hilo.
  - "Visto" lleva las caras de quienes leyeron, hasta tres encimadas. TalkBack lee "Visto por Karla".
  - Avisos, en la bandeja y en la tarjeta en vivo: la cara de quien escribió o de quien trata el aviso, con el tipo en una insignia. Sin persona (recordatorios, rutina, membresía) queda el ícono.
  - En el video, la foto de Karla es un degradado de demo subido con `PUT /api/me/photo`.

## Rendimiento

Ver [`rendimiento.md`](rendimiento.md):

- Tiempos por cuadro en profile de los momentos con más movimiento, con una línea base del emulador.
- Arranque y tamaño del APK.
- Lo que se arregló al medir.

## Pendiente

- **Rendimiento en un teléfono real de gama media:** el emulador no permite confirmar < 16 ms al rasterizar; su piso ya es 23 ms. El comando y lo que hay que mirar están en `rendimiento.md`.

## Cifras que no ruedan de nuevo

Antes, cada vez que se volvía a una pestaña, las cifras rodaban otra vez y la racha pasaba por "39 días" o "06 días". Las kcal y el peso también giraban, y el anillo, las barras y la curva volvían a llenarse desde cero.

Ahora la app recuerda lo que ya mostró en la sesión (`Shown`, en `fx/motion.dart`):
- Una cifra, un anillo, una barra o una curva se animan la primera vez que muestran un valor en la sesión o cuando el valor cambia.
- Si cambió desde la última vez, cada cifra rueda desde la que se vio, no desde cero.
- Al volver a una pestaña ya vista, el valor aparece quieto.
- Se olvida al entrar o salir de una cuenta.
- Cubre la racha y su llama (Hoy), el anillo de kcal y las barras de macros (Hoy y Comer), y en Progreso el peso, la curva, los totales, las medidas y los récords.

Video `14-cifras.mp4` (30 s, API real): primero se recorren Hoy, Comer y Progreso por primera vez y todo rueda. En la segunda vuelta, "17 días", "863" y "66.5", con su anillo y su curva, aparecen quietos.

Prueba de widgets: recorre las cinco pestañas y luego vuelve por todas en los dos sentidos. En la segunda vuelta no debe empezar ninguna animación de cifras, anillos, barras ni curvas. Sin la memoria, esa vuelta arrancaba 128.

## Rutina Club

El producto se llama Rutina Club (rutinaclub.com). En la app cambió todo lo que la persona ve, y lo interno quedó igual. `15-marca-antes-despues.png` compara la pantalla de carga, el permiso de avisos, Sesiones abiertas, el lanzador y Mi cuenta: arriba antes, abajo después.

- **Nombre visible**:
  - `android:label` del lanzador y del diálogo del sistema ("Allow Rutina Club to send you notifications?").
  - El título de la app, la pantalla de carga y su etiqueta de TalkBack.
  - Entrar con invitación ("Con tu cuenta de Rutina Club…"), el aviso de avisos apagados y la versión al pie de Mi cuenta ("Rutina Club 1.0.0").
- **User-Agent**: `RutinaClub/<versión> (Android …; modelo)`, como dice `docs/API.md`. Sesiones abiertas reconoce también `easyGym/…`, el de las sesiones abiertas antes del cambio.
- **Ícono y splash**: siguen con la pesa sobre el degradado de la marca, sin texto. Es limpia, se lee en 48 dp y el nombre la acompaña en el lanzador y en la pantalla de carga.
- **El canal de avisos** se sigue llamando "Avisos" (no nombraba la marca). Su id interno `avisos` es el que usa la API para mandar los push.
- **Identificador**: el `applicationId`, el `namespace` y el paquete Kotlin son `com.rutinaclub.app` (la app no estaba publicada). El `google-services.json` es el del proyecto Firebase "Rutina Club" (id interno `easygym-bbe90`), que trae los dos clientes, `com.rutinaclub.app` y el viejo `com.easygym.app`. El canal nativo de Flutter pasó a `rutinaclub/avisos`; vive solo dentro de la app, así que no rompe nada.
- **Sin cambio**, a propósito:
  - El paquete Dart `easygym` y la clase `EasyGymApp`.
  - Las claves de almacenamiento y los datos de prueba que trae la API.


## Avisos push reales

`16-push-real.mp4` (1:37) muestra un push real de FCM, sin simular nada: la API firmó con la cuenta de servicio del proyecto `easygym-bbe90` y Google entregó el aviso al emulador (`com.rutinaclub.app`, Android 15 con Google Play). Lucía entró y activó los avisos desde la bandeja ("Allow Rutina Club to send you notifications?"). Antes de cada evento, la app se cerró deslizándola fuera de recientes.

| Momento | Qué pasa |
|---|---|
| 0:06 | Se cierra la app desde recientes. |
| 0:12 | Karla le escribe desde la API. El aviso llega con la app cerrada. |
| 0:20–0:25 | Tocar "Karla Mendoza te escribió" en la bandeja abre la app en frío, directo en el hilo con Karla, y el mensaje nuevo está abajo. |
| 0:29–0:36 | Se cierra la app y Karla guarda la rutina de Lucía. |
| 0:44–0:48 | Tocar "Tu rutina cambió" abre Entreno con la rutina "Torso / Pierna 4 días". |
| 1:00–1:11 | Se cierra la app (el proceso ya no existe: `pidof` vacío) y se bloquea el teléfono. Karla escribe con la pantalla apagada. |
| 1:18 | Al encender, el aviso está en la pantalla bloqueada. |
| 1:26–1:31 | Tocar el aviso desbloquea y abre el hilo con Karla. |

En el log de la API queda cada envío real con el id de mensaje que devuelve FCM, en lugar de `[push sin FCM]`:

```
Push: FCM del proyecto easygym-bbe90.
FCM envió fsLr8m2vTXC1… · Karla Mendoza te escribió (0:1796848688843152%c360ada1c360ada1)
FCM envió fsLr8m2vTXC1… · Tu rutina cambió (0:1796848712097290%c360ada1c360ada1)
FCM envió fsLr8m2vTXC1… · Karla Mendoza te escribió (0:1796849080471079%c360ada1c360ada1)
```

El cuadro blanco de un instante al tocar el aviso es la ventana de arranque que dibuja Android antes del splash; es igual en cualquier app que se abre en frío.

## Entrar, crear cuenta e invitación

`17-entrada.mp4` (1:11) muestra la entrada nueva ("Malla viva") en el emulador, contra la API local:

| Momento | Qué pasa |
|---|---|
| 0:02 | Con la app cerrada, se abre el enlace `https://app.rutinaclub.com/invitacion/…`. La app arranca y va directo a la invitación. |
| 0:05 | Primero se ve la invitación: la marca de Gym Titan, Karla con su foto ("Te invita Karla Mendoza"), el correo invitado, cuándo vence y un solo botón, "Unirme a Gym Titan". |
| 0:13 | Al unirse solo se pide lo que falta: el nombre y una contraseña. El correo ya viene puesto y no se edita. La cabecera se compacta con el teclado, pero sigue mostrando quién invita. |
| 0:20 | Se celebra con "¡Ya eres parte de Gym Titan!" (insignia ✓ y confeti), y el logo del gym vuela a la cabecera de Hoy. |
| 0:24 | Bienvenida → Entrar. Con una contraseña mala, el error sale en la hoja y la contraseña queda seleccionada con el teclado abierto, para reescribirla sin tocar nada. |
| 0:35 | Con la contraseña correcta, Lucía entra en Hoy. |
| 0:40 | Crear cuenta: nombre, correo (teclado de correo) y contraseña con medidor; Enter pasa de un campo al siguiente. Termina en "Hola, Martin", que explica cómo llegará su invitación. |
| 0:56 | Olvidé mi contraseña: el correo pasa ya escrito, se envía el enlace y aparece "Revisa tu correo." con Reenviar en 0:30. |

El tema oscuro (Coach Karla), los 360×640 con teclado y las etiquetas de TalkBack se revisaron en el emulador. Además, las pruebas de widgets cubren los 360×640 y las etiquetas.

## Marca Check en la app

`18-marca-app.mp4` (0:46) va del lanzador a un aviso real, con la marca de la plataforma en el emulador:

| Momento | Qué pasa |
|---|---|
| 0:02 | En el cajón de apps, el ícono nuevo: el símbolo de Rutina Club sobre naranja. |
| 0:04 | Al tocarlo, el ícono se abre en el splash naranja. El símbolo pasa sin salto a la pantalla de carga (mismo lugar y tamaño) y luego a la bienvenida. |
| 0:06 | Bienvenida: la malla naranja con el logo vertical, el título en Bricolage y el texto grafito encima. Los botones son naranja plano con texto grafito. |
| 0:14 | Entrar: el símbolo encabeza la hoja; con el teclado, la cabecera se compacta. |
| 0:20 | Hoy, dentro de Gym Titan: la app toma los colores del gym y vuelve a Manrope. |
| 0:32 | Con la app cerrada, Karla escribe. El aviso llega por FCM con el ícono nuevo en la barra y en la bandeja. |
| 0:46 | Tocar el aviso abre el hilo con Karla. |

El modo oscuro (el naranja claro `#FF6A33` sobre los neutros oscuros) se revisó en el emulador. `test/brand_test.dart` verifica los contrastes de `docs/MARCA.md` y que la app siga el modo del teléfono sin gym y tome la marca del gym con uno.
