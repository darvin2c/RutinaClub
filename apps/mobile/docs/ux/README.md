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

## Pendiente (siguientes pantallas, tras el visto bueno)

- Ícono de la app y splash nativo de Android: aún son los de Flutter (se ven ~1 s antes del arranque con la marca; recortado del video). Va con "Entrar".
- Entrar, organizaciones/invitación, Comer, Foto del plato, Progreso, check-in, Mensajes y Perfil con este mismo lenguaje; ficha "Cómo se hace" con el video 3D (nuevo contrato `demo3d`).
- Perfil de rendimiento documentado (`rendimiento.md`) y video de recorrido completo en claro/oscuro con dos marcas, al final.
