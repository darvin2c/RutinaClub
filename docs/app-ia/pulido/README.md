# Pulido UX de la app

`recorrido-a.mp4`: el recorrido del directo en el emulador (Hoy, catálogo, perfil, contratar), con la API local.

`recorrido-b.mp4`: el pulido B en el emulador: Hoy del directo en naranja plano y «tu entrenador IA»,
el catálogo con el oficio («Entrenadora · Surco y online») y el perfil con su franja y la nota al frente.

`recorrido-c.mp4`: la entrada nueva en el emulador, con la API local. Va en dos partes:
- desde el arranque en frío: la bienvenida con la conversación con la IA en vivo, los caminos, crear
  cuenta (teclado, «siguiente», medidor de la contraseña, el botón a la vista) y la invitación;
- entrar: «siguiente», mostrar la contraseña y la ficha.

`c/`: el pulido C, la entrada completa:
- bienvenida, caminos, crear cuenta (directo y profesional), tu espacio, tu gym;
- entrar (vacío, con errores y con el teclado), olvidé mi contraseña y revisa tu correo;
- la invitación: código, tarjeta con la marca de quien invita, y unirse.

Va en las tres condiciones. Suma siete pantallas internas a 412 dp para ver las sombras: ahora las
capturas pintan las sombras reales (`debugDisableShadows = false`; antes flutter_test las dibujaba
como bloques corridos).

`b/`: el pulido B, antes (base 57ba6e1) a la izquierda y después a la derecha, en las mismas tres
condiciones: la entrada, el directo, el profesional (hilo, propuesta, clientes, ficha, mensajes,
biblioteca, perfil público) y el cliente (Hoy, entreno, sesión, comer, foto del plato, progreso, check-in).

`biblioteca-catalogo/`: la biblioteca del profesional y el catálogo (ítems 8 y 9 de la cola), en las
mismas tres condiciones (`-412`, `-360-130`, `-412-oscuro`):
- antes (base 12615b1) y después: la biblioteca (ahora con Ejercicios, Alimentos y Plantillas y la
  cabecera fija), el catálogo con los filtros de especialidad y puntuación, y el perfil con sus idiomas
  y «Reportar» en cada reseña;
- las pantallas nuevas, con las tres condiciones lado a lado: alimentos de las Tablas Peruanas, un
  alimento con sus macros por porción, plantillas, una rutina base («Usar como base en Crear con IA»),
  una dieta base, las hojas de puntuación y especialidad, y reportar una reseña.

Después, en `pro-biblioteca-*` el antes es la base 1346f06: a 360 dp/130 % la fila de pestañas se cortaba
(«Ejercicios» desplazada, «Plantillas» fuera); ahora las tres entran enteras y se achican parejas. Y
`pro-ejercicio`: tocar un ejercicio abre su ficha (músculos, pasos, consejos y errores, sin lo del plan).

Las pruebas: `test/biblioteca_test.dart` y `test/catalogo_filtros_test.dart` (incluyen 360 dp/130 % sin
desbordes y todo tocable para TalkBack; pasan también con `--dart-define=PULIDO=true`).

`invitaciones/`: aceptar una invitación de equipo en la app (ítem 2 de la cola), antes (base) y después,
en las tres condiciones: el sobre en la barra de arriba (`equipo-inicio`), las invitaciones primero en
«Tus espacios» (`equipo-selector`), la invitación de entrenador que antes mandaba al panel web
(`equipo-invitacion`) y la pantalla sin espacio con la invitación que espera (`equipo-sin-espacio`).
Prueba: `test/invitaciones_test.dart`.

`retomar/`: lo que quedó a medias con la IA (ítem 3 de la cola). «Para retomar» en Inicio, antes y
después (`retomar-inicio`), y la lista completa en `/pro/hilos` (`retomar-lista`). Prueba:
`test/hilos_abiertos_test.dart`.

`ficha/`: la ficha del cliente desde Clientes (ítem 5 de la cola), antes y después. Arriba, su estado (#58)
con el porqué y su plan con «Armar» lo que falta (`ficha-arriba`); el check-in con la nota, todas las
medidas, las fotos y el comentario ya dejado (`ficha-checkin`); y revisar y comentar (`ficha-revisar`).
Prueba: `test/ficha_cliente_test.dart`.

`crear-con-ia/`: Crear con IA completo (ítem 6 de la cola). Ajustar el plan que ya tiene (`ajuste-rutina`): el
borrador parte de su rutina tal cual; antes la app respondía «Ajustar un plan que ya tiene llega pronto».
Sin plan que ajustar (`ajuste-sin-plan`), ofrece armar uno nuevo con el mismo pedido. Desde una plantilla
de la biblioteca (`plantilla-pregunta`, `plantilla-selector`): se elige el cliente con buscador y la rutina
parte de la plantilla (`fromTemplateId`). Para varios clientes (`varios-pregunta`, `varios-selector`,
`varios-listo`): se eligen dos o más, sale un hilo para cada uno (`/api/ai/threads/batch`) y cada uno se
abre desde el mensaje o desde Para retomar. Si el pedido no dice qué, pregunta «¿Qué les armo?». Prueba:
`test/crear_con_ia_test.dart`.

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

## inicio/

`pro-inicio`: el resumen del día bajo el pedido (el campo no baja con letra grande) («Hoy entrenan 3 de tus 9 clientes…»). Cuenta personas, no
cosas, como «Necesitan atención». «Revisar» un check-in abre la ficha del cliente. Prueba:
`test/inicio_resumen_test.dart`.
