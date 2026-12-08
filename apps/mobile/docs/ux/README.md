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

## Pendiente (siguientes pantallas, tras el visto bueno)

- Entrar, organizaciones/invitación, Comer, Foto del plato, Progreso, check-in, Mensajes y Perfil con este mismo lenguaje; ficha "Cómo se hace" con el video 3D (nuevo contrato `demo3d`).
- Perfil de rendimiento documentado (`rendimiento.md`) y video de recorrido completo en claro/oscuro con dos marcas, al final.
