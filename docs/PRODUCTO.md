# Rutina Club: producto (rumbo del 10 de diciembre de 2026)

Rutina Club es una **app con IA** para que entrenadores y nutricionistas armen y sigan
rutinas y dietas, y para que sus clientes las cumplan. **Todo se crea desde la app**, con
ayuda de la IA. El panel web es una excepción: solo para organizaciones, para ver
reportes y manejar su equipo.

Decisiones del 12 de diciembre de 2026 (auditoría, [AUDITORIA-PRODUCTO.md](AUDITORIA-PRODUCTO.md)): el panel del independiente, las cifras del catálogo, la segunda excepción de la regla de oro, cómo se decide la atención y qué pasa al vencer la prueba del directo.

Esto reemplaza al diseño anterior, donde todo se creaba en el panel y la app solo servía
al cliente.

## Quién la usa

| Tipo de usuario | Dónde trabaja | Qué hace |
|---|---|---|
| **Organización** (gym) | App + panel web | Dueño o administrador. En la app hace lo mismo que un entrenador. En el panel ve los reportes y maneja su equipo (entrenadores, nutricionistas e invitaciones). |
| **Entrenador independiente** | App + panel web reducido | Su propio espacio con sus clientes. Crea con IA, aprueba y hace el seguimiento en la app. En el panel solo tiene Marca, Usuarios de su cuenta y Ajustes, sin los Reportes de equipo. |
| **Entrenador o nutricionista de un gym** | Solo la app | Lo mismo, con los clientes que el gym le asigna. |
| **Cliente final** | Solo la app | Cumple su rutina y su dieta, registra comidas con foto, hace check-ins y escribe a su profesional. |
| **Usuario directo (sin profesional)** | Solo la app | Descarga la app por su cuenta y paga él mismo. La IA hace de entrenador y de nutricionista: arma su rutina y su dieta y las va ajustando. |

- Es una sola app Android. Cada persona ve lo suyo según su rol en cada espacio, y una misma persona puede estar en varios espacios. Por ejemplo, Karla entrena en Gym Titan y también tiene su espacio propio.
- Cada espacio tiene su marca (nombre, logo y color). Si no elige color, usa el naranja de Rutina Club.

## Regla de oro de la IA

1. **La IA propone y el profesional aprueba.** Nada generado por la IA le llega al cliente sin la aprobación del entrenador o del nutricionista. Hay dos excepciones:
   - el usuario directo, que no tiene profesional (ver más abajo);
   - el reemplazo simple de equipo: si al cliente le falta un equipo ese día, la IA lo cambia por un ejercicio del mismo movimiento y se aplica solo por ese día. Viene apagado, lo activa la organización en Ajustes, y nunca aplica con dolor, una lesión o un cambio permanente.
2. **Se le pide a la IA con contexto.** El profesional escribe o dicta lo que sabe, por ejemplo: «Lucía, 4 días, quiere bajar grasa, le duele la rodilla derecha, entrena en casa con mancuernas». La IA suma lo que ya sabe del cliente: su ficha, su historial, sus check-ins y sus comidas.
3. **La IA vigila y ajusta sola con el tiempo.** Detecta series que no se completan, pesos estancados, comidas fuera del plan, check-ins con cambios o mensajes de dolor. Con eso **prepara una propuesta de ajuste** que queda esperando la aprobación del profesional.
4. **Modelos:**
   - **Jev** para todo lo que sea clasificar o decidir: elegir ejercicios y alimentos del catálogo, detectar riesgo y estimar porciones de la foto.
   - **Quién necesita atención** no lo decide un modelo: son reglas deterministas (días sin entrenar, sin registrar comidas, check-ins sin revisar, membresías por vencer, ficha incompleta, molestias mencionadas), predecibles y con prueba.
   - **ChatGPT Luna** para todo lo que sea redactar: explicaciones, resúmenes de check-in, sugerencias de respuesta y notas para el cliente.
   - Las dos se usan siempre, cada una en su papel; ninguna es respaldo de la otra.
5. **La IA solo elige del catálogo real:** los ejercicios del catálogo y los alimentos de las Tablas Peruanas (INS/CENAN) más algunas recetas propias. Las cifras salen de los datos (`packages/db/seed/data`), no de este documento. No inventa ejercicios ni alimentos, y las calorías salen de la tabla.

## La app del profesional (entrenador, nutricionista o dueño)

### Inicio: «Por aprobar» primero
- **Propuestas de la IA esperando aprobación:** rutinas y dietas nuevas, y ajustes que la IA detectó. Cada propuesta trae el motivo en una línea. Se aprueba, se edita o se descarta.
- **Necesitan atención:** quien no entrena hace X días, quien no registra comidas, check-ins sin revisar y membresías por vencer.
- Un resumen corto del día.

### Crear con IA (el botón principal)
1. **Para quién:** uno o varios clientes, o «plantilla».
2. **Qué:** rutina, dieta o ajuste.
3. **Contexto:** texto libre o dictado por voz. Es opcional si la ficha del cliente ya está completa. La IA muestra qué datos va a usar y cuáles faltan.
4. **Borrador:** la IA arma la rutina (días, ejercicios, series, repeticiones, descanso y progresión) o la dieta (comidas, porciones, calorías y macros), con una explicación corta de por qué.
5. **Editar conversando o tocando:**
   - Conversando: «cambia la sentadilla por prensa», «baja a 1800 kcal», «sin lácteos».
   - Tocando: cambiar un ejercicio, ajustar series o reemplazar un alimento.
6. **Aprobar y asignar.** El cliente recibe un aviso.

### Clientes
- **Lista** con su estado: al día, necesita atención o sin plan.
- **Ficha:** objetivo, nivel, lesiones y molestias, equipo disponible, días y tiempo, preferencias, alergias y medidas. Es el contexto que usa la IA. La primera vez la llena el cliente al aceptar la invitación, con preguntas guiadas, y el profesional la puede completar.
- **Progreso:** cumplimiento, cargas, peso, medidas, fotos y check-ins, con un resumen de la IA.
- **Invitar cliente** desde la app con un enlace por WhatsApp.

### Mensajes
- Chat con cada cliente.
- La IA sugiere la respuesta y el profesional la edita y la envía.

### Biblioteca
- Ejercicios, alimentos y las plantillas propias, que la IA también usa.

## La app del cliente
Lo que ya existe, con mejoras:
- **Hoy:** qué le toca.
- **Entrenar:** sesión guiada, registro de pesos y repeticiones, temporizador.
- **Comer:** plan del día y foto del plato con calorías.
- **Progreso y check-in.**
- **Mensajes** con su profesional.
- **Pedir un cambio:** por ejemplo «hoy no tengo barra» o «me duele el hombro». La IA prepara la alternativa y el profesional la aprueba.
  - Mientras espera, el cliente no ve la alternativa de la IA: solo que su profesional lo está revisando.
  - Los reemplazos simples de equipo pueden aprobarse solos si la organización lo activa (apagado por defecto). Es la segunda excepción de la regla de oro.

## La app del usuario directo (venta al usuario final)
- **Ingreso:** «Quiero entrenar por mi cuenta». Un cuestionario guiado recoge su objetivo, nivel, lesiones, equipo, días, preferencias y alergias. Incluye un filtro de salud tipo PAR-Q.
- **Sin aprobación profesional:** la IA aplica sus planes directo. Para eso tiene límites más conservadores:
  - progresiones prudentes;
  - no baja de un mínimo de calorías;
  - no indica nada médico.
- **Si hay una señal de riesgo** (dolor, una condición médica, embarazo o una pérdida de peso muy rápida), no ajusta sola y le recomienda ver a un profesional.
- **El resto es igual a la app del cliente:** Hoy, Entrenar, Comer con foto, Progreso y el chat con la IA en lugar del profesional.
- **Puerta a un profesional:** desde la app puede pasar a trabajar con un entrenador o nutricionista del catálogo.

## Catálogo de profesionales (como Uber)
- **Quién aparece:** los entrenadores y nutricionistas, independientes o de un gym, que eligen aparecer.
- **El perfil muestra:**
  - foto, especialidad y modalidad (presencial, en línea o ambas), con su zona;
  - idiomas;
  - **puntuación de 1 a 5 estrellas** y número de reseñas;
  - clientes activos, tiempo de respuesta y resultados agregados (por ejemplo, el cumplimiento medio de sus clientes).
- **Sin precios en la app:** la tarifa la acuerdan el profesional y el cliente entre ellos.
- **Búsqueda y filtros:** objetivo (bajar grasa, ganar músculo, rehabilitación, rendimiento), especialidad, modalidad, distrito, puntuación y disponibilidad.
- **Contratar:** el usuario directo elige un profesional y le envía su ficha. El profesional acepta, el usuario pasa a ser su cliente y desde ahí aplica la regla de aprobación. Su historial de entrenamiento y su progreso van con él.
- **Puntuación:**
  - solo puntúa quien fue cliente al menos 2 semanas;
  - estrellas y un comentario, con nueva oportunidad cada mes;
  - el profesional puede responder;
  - las reseñas falsas u ofensivas se moderan; la IA ayuda a detectarlas con Jev.
- **Orden del catálogo:** puntuación, cumplimiento real de sus clientes, tiempo de respuesta y cercanía. No es solo pagar para salir arriba.
- **Sin comisión:** el catálogo es un canal para que los profesionales consigan clientes. Cada cliente nuevo es un usuario más por el que paga el profesional (ver «Modelo de negocio»).

## El panel web (organizaciones; el independiente, reducido)
- **Reportes:** clientes activos, cumplimiento de rutinas y dietas, retención, y la carga y el rendimiento de cada entrenador.
- **Equipo:** invitar, cambiar rol, quitar y asignar clientes a profesionales.
- **Marca y ajustes** de la organización.
- El **profesional independiente** entra al panel solo para Marca, Usuarios de su cuenta y Ajustes; no tiene Reportes ni Equipo.
- No se crean rutinas ni dietas en el panel; eso se hace en la app.

## Entrada a la app
- «Tengo una invitación»: cliente o miembro de un equipo.
- «Soy entrenador o nutricionista»: crea su espacio independiente en la app.
- «Tengo un gym»: crea la organización. Usa la app, y además el panel para reportes y equipo.
- «Quiero entrenar por mi cuenta»: el usuario directo.
- «Entrar».

## Modelo de negocio
- **Se cobra por usuario de la app.**
- **Paga el dueño de la cuenta:**
  - la organización paga por los usuarios de su gym;
  - el entrenador independiente, por los suyos;
  - el cliente final de un profesional no le paga nada a Rutina Club.
- **Única excepción:** el usuario directo, sin profesional, paga su propio cupo.
- **Al vencer la prueba del directo** sin suscribirse:
  - su plan sigue visible y puede seguir entrenando el último plan aprobado;
  - el entrenador IA queda en pausa (sin chat nuevo ni ajustes) hasta que se suscriba;
  - no se borra nada;
  - la app se lo dice con un mensaje amable, sin montos, y el botón «Seguir con mi entrenador IA».
- **Al contratar en el catálogo,** el usuario directo pasa a ser cliente del profesional y su cupo lo paga desde entonces el profesional.
- **Los montos no se definen aquí.**

## Qué se conserva del trabajo anterior
- **La API:** Hono, Better Auth, Postgres, tiempo real, avisos FCM, la IA (`apps/api/src/ai`), la foto del plato, las organizaciones y membresías, los roles y la visibilidad por entrenador.
- **Los datos:** el catálogo de ejercicios y de alimentos, y los grupos de intercambio.
- **La app del cliente**, como base de esa parte.
- **La marca:** Check (naranja con letra blanca) y el color propio de cada espacio.
- **El despliegue:** VPS con Cloudflare Pages y el túnel `rutinaclub`.

## Qué se rehace
- **La app:** queda centrada en el profesional y la IA, con un modo cliente.
- **El panel:** queda solo con reportes y equipo.
- **La web:** se vende como «la app con IA para entrenadores y nutricionistas».
