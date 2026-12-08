# Revisión del panel: hallazgos y arreglos

Revisión según `docs/ACEPTACION.md` (puntos 1–3), contra la API real con la semilla demo y con una organización nueva vacía.

- **Capturas**: `docs/revision/<escenario>/<ancho>-<tema>[-marca]/<pantalla>.jpg`. Las genera `pnpm --filter @easygym/web revision`, el guion `e2e/revision/capturas.spec.ts`.
- **Escenarios**:
  - `publico`: pantallas sin sesión.
  - `dueno-demo`: dueño con la demo, con marca clara (menta `#6ee7b7`) y oscura (azul marino `#1e3a8a`).
  - `admin`, `entrenador` y `nutricionista`, con la demo.
  - `cliente`: una cuenta de cliente que entra al panel.
  - `organizacion-nueva`: dueño de una organización recién creada, vacía.
- **Variantes**: anchos 1440 y 390, temas claro y oscuro.
- **Registro automático**: el guion anota errores de consola y desbordes horizontales en `problemas.json`.

## Hallazgos

| # | Dónde | Hallazgo | Arreglo |
|---|---|---|---|
| 1 | Todo el panel | No había modo oscuro. | Menú de cuenta (abajo a la izquierda) con "Tema del panel": como el sistema, claro u oscuro. Se aplica antes de pintar (sin parpadeo), sigue al sistema si cambia, y también lo usan los avisos (toasts). |
| 2 | Pantallas sin organización, en oscuro | El azul de fábrica no tenía su versión para fondo oscuro; los botones se veían distintos a los de una organización. | La paleta de fábrica se aplica con `brandColorCss`, igual que la de cualquier organización, en claro y oscuro. |
| 3 | Todo el panel | Si la sesión vencía a mitad de uso, cada pantalla mostraba "Tu sesión terminó" y no había cómo seguir. | Un 401 en cualquier consulta o guardado lleva a "Entrar" y, al entrar, de vuelta a la misma pantalla. |
| 4 | Todo el panel | Sin aviso al perder la conexión. | Barra fija "Sin conexión. Lo que guardes se enviará cuando vuelva." Los guardados quedan en pausa y salen al volver. |
| 5 | Invitación que no existe | Solo decía "No encontramos la invitación.", sin salida. | Título claro, qué hacer ("pide un enlace nuevo") y enlace a "Entrar"; si es un error de red, botón "Reintentar". |
| 6 | Página no encontrada | Texto suelto, sin marca. | Misma tarjeta que las pantallas de entrada, con explicación y botón "Ir al inicio". |
| 7 | Inicio, organización nueva | "Igual que en noviembre" con 0 clientes, "0 llegaron hoy", "0 personas". | "Invita a tu primer cliente", "Ninguno llegó hoy", y sin contador si nadie necesita atención. |
| 8 | Editores de rutina y dieta | Salir a mitad (otro menú, atrás, recargar, cerrar la pestaña) perdía todo lo escrito. | Borrador automático en el navegador por organización y rutina/dieta, aviso "Recuperamos cambios que no guardaste" con "Descartarlos", y pregunta "¿Salir sin guardar?" al irse. |
| 9 | Marca, Ajustes, Resumen del cliente | Salir con cambios sin guardar los perdía sin avisar. | Pregunta "¿Salir sin guardar?" (también al cerrar o recargar la pestaña). |
| 10 | Clientes | La tabla solo se usaba con el mouse y solo el nombre abría la ficha. | Toda la fila abre la ficha; `/` lleva al buscador, ↓ baja a la tabla, ↑ ↓ Inicio Fin para moverse, Enter para abrir. Leyenda de atajos bajo la tabla. `/` también en Ejercicios y Alimentos. |
| 11 | Equipo, Check-ins | Cambiar rol, quitar miembro, cancelar invitación y revisar check-in esperaban a la API para verse. | Actualización optimista: se ve al instante, vuelve atrás si falla (con aviso) y luego se confirma con la API. |
| 12 | Check-ins | Con la revisión optimista, si el guardado fallaba se perdía el comentario escrito. | El comentario queda como borrador hasta que se guarda; si falla, aviso "No se guardó la revisión" y el texto sigue ahí. |
| 13 | Editores, Mensajes | Enter podía enviar dos veces mientras se guardaba (doble toque). | Se ignora el envío mientras hay uno en curso. |
| 14 | Ficha del cliente | Las pestañas no se movían con flechas (patrón de pestañas). | ← → Inicio Fin entre pestañas; solo la activa entra en el orden de Tab. |
| 15 | Todo el panel | Cambiar de pantalla o de pestaña era un salto brusco. | Fundido corto (200 ms) al entrar a cada pantalla y pestaña; se apaga con "reducir movimiento". |
| 16 | Ficha › Rutina y Dieta, 390 px | El título se apretaba en una columna de una palabra por línea al lado de los botones. | El título toma su ancho y los botones bajan a la siguiente línea. |
| 17 | Clientes, 390 px | La tabla de 780 px quedaba cortada con desplazamiento lateral. | En móvil, una tarjeta por cliente: nombre, estado, entrenador, rutina, dieta y cumplimiento. |
| 18 | Alimentos, 390 px | La tabla quedaba cortada (proteína y grasas fuera de vista). | En móvil, una tarjeta por alimento con kcal, macros y porciones. |
| 19 | Equipo, 390 px | Nombres y correos cortados ("Diego R…", "diego@de…") por el selector de rol. | El selector y quitar bajan a su propia fila en móvil. |
| 20 | Editor de dieta | La hora salía cortada ("07:30 a"). | Campo de hora más ancho. |
| 21 | Editor de rutina, 390 px | Nombres de ejercicio cortados ("Press inclinado con mancue…"). | El nombre se parte en dos líneas en vez de cortarse. |
| 22 | Ficha de un cliente ajeno (entrenador o nutricionista) | "No encontramos a ese cliente" con un "Reintentar" que no servía. | Sin "Reintentar" en errores de no existe o sin permiso; explica que solo ve a sus clientes asignados y ofrece "Volver a clientes". |
| 23 | Inicio de entrenador y nutricionista | "Necesitan atención" ocupaba media pantalla con el resto vacío. | Ocupa todo el ancho cuando no hay plan ni equipo al lado. |
| 24 | Todo el panel | No había dónde cambiar tu nombre ni tu celular (el botón "Escribir por WhatsApp" de la app sale de ese celular), ni contraseña, sesiones o eliminar cuenta. | Pantalla **Mi cuenta** (menú de cuenta): datos y celular, estado del correo con "Enviarme el enlace", cambiar contraseña (con "Cerrar sesión en mis otros dispositivos"), dónde tienes la sesión abierta con "Cerrar las demás" y "Cerrar sesión en todos lados", y eliminar cuenta con contraseña. |
| 25 | Mi cuenta, dueño | Eliminar la cuenta siendo dueño dejaría la organización sin nadie a cargo. | Aviso previo ("Gym Titan está a tu nombre…") y, si la API lo rechaza, enlace directo a Ajustes › Organización. |
| 26 | Ajustes | El dueño no podía pasar la organización ni eliminarla. | Zona **Organización** (solo el dueño): "Pasar la organización a otra persona" (queda como administrador) y "Eliminar la organización" escribiendo su nombre exacto. |
| 27 | Crea tu organización (sin organización) | No había cómo cerrar sesión ni eliminar la cuenta: la única salida era crear una organización. | "Cerrar sesión" y "Eliminar mi cuenta" al pie. |
| 28 | Restablecer contraseña | Una sola caja (un error de tipeo te dejaba fuera), el botón se podía tocar dos veces y al terminar llevaba a Entrar sin decir nada. | "Repite la contraseña", botón "Guardando…" y aviso en Entrar: "Listo, guardamos tu contraseña nueva". Enlace vencido explicado. |
| 29 | Olvidé mi contraseña | Si la API no tenía correo decía "Por ahora no se puede…" (texto de algo pendiente). | Mensajes reales: demasiados intentos, sin conexión o el error de la API. Botón "Enviando…". |
| 30 | Enlace de verificación de correo | No había a dónde volver. | Página "Correo confirmado" o "No pudimos confirmar tu correo" con salida. |
| 31 | Ficha › Entrenamientos | Ejercicios sin peso (plancha) salían "— × 46". | "46 rep". |
| 32 | Ficha › Progreso | El eje del peso repetía "66" (redondeo de marcas con decimales). | Marcas enteras sin repetir. |
| 33 | Ficha › Progreso, 390 px | Nombres de récords cortados ("Curl de bíceps con…"). | Se parten en dos líneas. |
| 34 | Ficha, nombres largos, 390 px | El nombre se cortaba ("María de los Ángeles F…") y el objetivo largo quedaba oculto en una caja de una línea. | Nombre en hasta dos líneas; el objetivo crece con el texto. |
| 35 | Ficha › Dieta | "1 frutas · 1 huevos". | "Frutas: 1 · Huevos: 1". |
| 36 | Equipo, 390 px | Correos de invitaciones pendientes cortados por los botones. | Los botones bajan a su fila en móvil y el correo se ve entero. |
| 37 | Mensajes, organización nueva | Decía "Todo leído" sin ninguna conversación. | "Conversaciones con tus clientes" hasta que haya alguna. |
| 38 | Sin acceso (Equipo, Marca para entrenador o nutricionista) | Solo un texto, sin salida. | Explica a quién pedirlo y botón "Ir al inicio". |
| 39 | Ajustes › Organización, sin equipo | "Invita a alguien desde Equipo" sin enlace. | "Equipo" es un enlace. |
| 40 | Mensajes | Había que recargar para ver lo nuevo, no se podían mandar fotos ni saber si el cliente leyó. | En vivo (sin recargar): fotos (hasta 3, también pegando), "Enviando…" al instante, "Visto por …" y "Ver mensajes anteriores" sin perder la posición. Si se corta la conexión, "Reconectando…". |
| 41 | Todo el panel | Un check-in o mensaje nuevo pasaba desapercibido. | Campana de **Avisos** con el número sin leer, aviso emergente con "Ver" y "Marcar todo como leído"; cada aviso lleva a la conversación o a los check-ins del cliente. |
| 42 | Clientes, Alimentos, Entrenamientos | Las listas largas mostraban solo la primera página. | Se cargan por partes al bajar ("N de total" en clientes). |
| 43 | Ejercicios y editor de rutinas | "Demostración próximamente" (texto de algo pendiente). | Video del avatar 3D en bucle (frente/lado, pausa, lento) cuando el ejercicio lo tiene; sin video no se muestra nada en su lugar. |
| 44 | Menú lateral, Mensajes activo (revisión del supervisor) | El contador de no leídos salía como un círculo negro vacío: el estilo del ítem activo pintaba el número del mismo color que el fondo. | Contador con el color de marca y su texto propio en cualquier estado (también en la lista de conversaciones). |
| 45 | Chat (revisión del supervisor) | Todas las burbujas a la izquierda con el mismo estilo: no se distinguía cliente de equipo. | Equipo a la derecha con el color de marca, cliente a la izquierda en gris; mensajes seguidos del mismo autor agrupados (nombre una vez, hora al final del grupo); separadores "Hoy", "Ayer", "Martes, 1 de diciembre"; "Visto por …" bajo el último mensaje del equipo que el cliente leyó; baja solo al llegar un mensaje o terminar de cargar una foto. |
| 46 | Páginas largas, captura de página completa (revisión del supervisor) | El menú blanco terminaba a la altura de la pantalla y debajo se veía el fondo gris. | La columna del menú se pinta a lo alto de toda la página; el menú sigue fijo al bajar. |
| 47 | Mensajes, 390 px | El hilo no llegaba al fondo de la pantalla. | Ocupa todo el alto disponible. |
| 48 | Mi cuenta | Con muchas sesiones la lista se hacía interminable (27 para el dueño demo). | Se ven 5 y "Ver las N sesiones". |

Última tanda de capturas: base demo limpia contra la API nueva (PR #7), 640 pantallas en 7 escenarios × claro/oscuro × 1440/390 (+ marca clara y oscura). `problemas.json`: solo los 404 esperados de "invitación que no existe" y "cliente ajeno"; ningún desborde ni error de página.
