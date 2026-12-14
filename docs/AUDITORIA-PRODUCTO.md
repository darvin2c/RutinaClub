# Auditoría de producto (14 de diciembre de 2026)

Cada promesa de [PRODUCTO.md](PRODUCTO.md) revisada contra el código real de la API (`apps/api`), el panel (`apps/web`) y la app (`apps/mobile`), con la prueba que la cubre.

- **hecho**: existe, funciona según el código y tiene prueba.
- **parcial**: existe, pero falta una parte o la prueba no comprueba la promesa. Se dice qué falta.
- **falta**: no existe.

Las rutas son relativas a `apps/api/src`, `apps/web/src` y `apps/mobile/lib`. Las pruebas de la API están en `apps/api/test`, las de Flutter en `apps/mobile/test`, y el e2e del panel en `apps/web/e2e`.

> **Cómo se prueba la app del profesional.** La app de producción usa los repositorios reales (`main.dart`: `ApiProRepository`, `ApiAiRepository`…).
>
> - **`test/pro_api_test.dart`:** prueba esos mismos repositorios sobre `FakeApi`, con respuestas grabadas de la API local con la semilla demo (`test/fixtures/api/pro/`, como Karla en Gym Titan). Cubre:
>   - Inicio y la ficha de un cliente.
>   - Aprobar una propuesta, desde el mazo y con nota.
>   - Clientes y Biblioteca.
>   - Crear con IA: parse, creación del hilo y su stream.
>   - Mensajes, con la respuesta que sugiere la IA, enviada tal cual o editada.
>   - Editar el borrador: parecidos, cambiar ejercicio y series con `If-Match`, deshacer y el 409 si cambió en otro lado.
>
>   Verifica lo que la app manda: cuerpos, parámetros y cabeceras.
> - **`pro_test`** sigue sobre los repositorios falsos (`fakeServices`). Prueba lo que depende de estados que la semilla no tiene, como el hilo con preguntas que van llegando por el stream.
> - **La entrada y la invitación de clientes** se prueban contra `FakeApi`.

## Resumen

| Área | hecho | parcial | falta |
|---|---|---|---|
| Quién la usa y marca | 7 | 0 | 0 |
| Regla de oro de la IA | 22 | 0 | 0 |
| App del profesional | 31 | 0 | 0 |
| App del cliente | 10 | 0 | 0 |
| Usuario directo | 14 | 0 | 0 |
| Catálogo | 17 | 0 | 1 |
| Panel web | 18 | 0 | 0 |
| Entrada a la app | 6 | 0 | 0 |
| Modelo de negocio | 6 | 1 | 0 |
| Camino a producción | 5 | 1 | 0 (y el correo, que bloquea abrir al público) |

Al día con lo integrado hasta #132 (14 de diciembre de 2026); los PRs abiertos se anotan con → PR #N. Una fila con un PR abierto sigue con su estado hasta que se integra. Las decisiones de #48 ya cuentan como hechas.

Lo más grave al auditar (12 de diciembre), y cómo quedó:

1. ~~**El PAR-Q no frena nada en el servidor.**~~ Hecho en #49: `409 NEEDS_CLEARANCE` en `POST /api/me/coach/plan`, y con un embarazo marcado la dieta no se ajusta sola. Queda un hueco: un «sí» marcado cuando ya tiene plan no frena los ajustes automáticos (ver «La app del usuario directo»).
2. ~~**Nadie puede asignar ni reasignar clientes.**~~ Hecho en #53: Panel › Equipo › Clientes.
3. ~~**El dictado por voz de la app es falso en producción.**~~ Hecho en #72: `DeviceDictation` con el reconocimiento del teléfono.
4. ~~**Un usuario directo que acepta la invitación de un profesional cuenta dos veces.**~~ Hecho en #49: su espacio personal se pausa.
5. ~~**Reportes no mide dietas ni retención.**~~ Hecho en #57.

Lo que más pesa hoy: el correo (falta `SMTP_URL`) y las claves de la IA en producción, y que el directo todavía no puede pagar (nada marca `paidUntil`).

---

## Quién la usa

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| Se crean los 5 tipos: gym, entrenador independiente, equipo de un gym, cliente y directo | hecho | `routes/onboarding.ts:32,64,102`, `routes/team.ts:250` / `ui/auth/entry.dart` | `cuentas-ficha.test.ts` «profesional independiente…», «gym: con distrito…», «usuario directo…»; Flutter `pro_test` «Entrada por caminos (API real)» |
| El dueño del gym hace en la app lo mismo que un entrenador | hecho | `pro_shell.dart` | `cuentas-ficha.test.ts` «gym: con distrito; el dueño puede armar rutinas y dietas» |
| Profesional de un gym: ve solo a sus clientes asignados | hecho | `lib/access.ts` (`visibleClientsWhere`) | `team.test.ts` «trainer ve solo a sus clientes…» |
| El entrenador independiente no tiene panel | hecho (decidido en #48) | El panel le da Inicio, Marca, Ajustes y Usuarios de tu cuenta (`lib/permissions.ts`). La app no tiene dónde editar la marca, así que hoy el panel es su único camino | `panel.test.tsx` «el dueño de un espacio de profesional: Inicio, Marca y Ajustes» |
| Una persona en varios espacios, cada uno por separado | hecho | `/api/me` (membresías) + `X-Org-Id` / cambio de espacio en `shell.dart` | `auth-isolation.test.ts` «una persona en dos organizaciones…»; `demo-and-ai.test.ts` «dueño, equipo y Lucía en dos organizaciones»; Flutter «…al pasar al espacio donde es cliente ve Hoy» |
| Marca por espacio: nombre, logo y color | hecho | `routes/orgs.ts:148,190` / `models/org.dart`, `shell.dart` | `team.test.ts` «ajustes y marca: solo owner/admin…»; e2e `marca.spec.ts`; Flutter «cambiar de organización cambia la marca…» |
| Sin color elegido, el naranja de Rutina Club | hecho | migración 0003, `schema.ts` (`#ff5a1f`) / `lib/brand.ts` / `rutina_club_marca.dart` | `color-de-fabrica.test.ts` (3); `logic.test.ts` «de fábrica, el naranja…»; Flutter `brand_test.dart` |

## Regla de oro de la IA

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| 1. Nada de la IA llega al cliente sin la aprobación del profesional | hecho | `/api/ai/*` cerrado al cliente, `routes/ai-approve.ts:93` | `ai-hilos.test.ts` «todas las rutas /api/ai/* como cliente → 403», «…el cliente recién ahí ve el plan» |
| …la única excepción es el usuario directo | hecho (decidido en #48) | `services/coach.ts`. Hay una segunda excepción: los reemplazos simples de equipo con `autoApproveEquipmentSwaps` (D6, `services/change-requests.ts:552`), que PRODUCTO.md sí menciona en «La app del cliente» | `coach.test.ts` «genera rutina y dieta como directo, se aprueban solas…»; `ai-pedidos.test.ts` «D6: con el interruptor…» |
| 2. El pedido lleva contexto en texto | hecho | `routes/ai.ts:215` (parse), `:378` | `ai-cobertura.test.ts` «encuentra al cliente por su nombre, saca los días y lo que dice…» (#61) |
| …la IA suma la ficha y el historial | hecho | `services/ai-context.ts:171-196,256` | `ai-hilos.test.ts` «con la ficha completa…»; `shared engine.test` «intermedio con récord…» |
| …la IA suma los check-ins y las comidas al generar | hecho (#55) | `ai-context.ts` › `recentOf`: el último check-in (su peso calcula la dieta) y los días con comidas. Falta la tendencia del peso y los patrones de horario | `ai-contexto.test.ts` |
| 3. Vigila: series que no se completan | hecho | `services/watcher.ts:106` | `ai-propuestas.test.ts` «sets_incomplete y easy_completion…» |
| Vigila: pesos estancados | hecho | `watcher.ts:199` | `ai-revision.test.ts` «load_stall: 3 semanas…» (función pura) |
| Vigila: comidas fuera del plan | hecho | `watcher.ts:443` | `ai-revision.test.ts` «food_off_plan…» (función pura) |
| Vigila: check-ins con cambios | hecho | `watcher.ts`: del check-in mira el peso (`weight_fast`/`weight_flat`) y, desde #125, la cintura: bajando grasa, si bajó 1 cm o más el peso quieto no recorta calorías. La nota pasa por la detección de dolor y alarma (`routes/tracking.ts` › `afterCheckin`, §6.3): con dolor abre la señal y corre `pain_reported` | `ai-revision.test.ts` «weight_fast y weight_flat…» (con la cintura) y «la nota del check-in: con dolor abre la señal y la propuesta pain_reported…» |
| Vigila: mensajes de dolor | hecho | `watcher.ts:305`, `services/ai-pain.ts:56` | `ai-propuestas.test.ts` «dolor en un mensaje → propuesta pain_reported…»; `ai-dolor.test.ts` (4) |
| Vigila sola con el tiempo (03:00 cada día y al registrar algo) | hecho | `jobs/watcher.ts:16` (cada 10 minutos; desde las 03:00 de cada espacio, una vez al día). Al registrar algo, `WatcherQueue.poke` (`services/watcher.ts:629`) desde `routes/workouts.ts:438,450,465` y `routes/tracking.ts:263,762,781` | `ai-cobertura.test.ts` «vence lo vencido en cada pasada; mira cada espacio una vez al día desde las 03:00» (#61); `vigilante-evento.test.ts` «dos check-ins con una bajada rápida abren la señal perdida_rapida sin llamar al vigilante a mano» (#130) |
| La propuesta queda esperando la aprobación | hecho | `routes/proposals.ts` | `ai-propuestas.test.ts` «aprobar aplica en el sitio…», «…el cliente no ve propuestas (D1)» |
| 4. Jev elige ejercicios y alimentos | hecho | `shared/ai/routine.ts:240`, `diet.ts:211`, `ai/decider.ts:20` | `ai-hilos.test.ts` «lesión de rodilla…»; `engine.test` |
| Jev decide si un cliente necesita atención | hecho (decidido en #48) | `services/inbox.ts:160-228` y el vigilante usan reglas fijas; Jev no participa | — |
| Jev detecta riesgo | hecho | `ai-pain.ts:56` | `ai-dolor.test.ts` «señal de alarma…» |
| Jev estima porciones de la foto | hecho | `routes/nutrition.ts:590`, `ai/jev.ts` | `demo-and-ai.test.ts` «Jev: arma el pedido…» |
| Luna redacta explicaciones, resúmenes, sugerencias y notas | hecho | `ai/author.ts` | `ai-autor.test.ts` (3); `ai-bandeja.test.ts`; `ai-redaccion.test.ts` |
| Las dos siempre, cada una en su papel; ninguna respalda a la otra | hecho | `ai/index.ts:17-39`: las dos, o las dos simuladas; si Luna falla se usa una plantilla, nunca Jev | `ia-proveedores.test.ts` «si falta cualquiera de las dos, todo va simulado…», «JevDecider: manda el pedido a System One…» (#130) |
| 5. 194 ejercicios | hecho (decidido en #48) | `seed/data/exercises.json` tiene **201** (medido al cargar en un Postgres vacío). El sitio ya dice 201 | `seed-data.test` solo exige ≥160 |
| 1631 alimentos de las Tablas Peruanas (INS/CENAN) | hecho (decidido en #48) | `foods.json` tiene 1631: 1615 de la TPCA 2023 del INS/CENAN y **16 recetas propias de Rutina Club** | `seed-data.test` «usa los alimentos del INS…» (>1000) |
| No inventa ejercicios ni alimentos | hecho | `ai/decider.ts:52` (rechaza opciones que no existen) | `demo-and-ai.test.ts` «Jev: más de 255 opciones…» |
| Las calorías salen de la tabla | hecho | `shared/ai/diet.ts` | `ai-hilos.test.ts` «…totales = suma de los alimentos de la tabla»; `nutrition.test.ts` «flujo completo con cálculo desde la tabla» |

## La app del profesional

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| Inicio, «Por aprobar»: ajustes que detectó la IA | hecho | `services/inbox.ts:288`, `routes/proposals.ts:59` / `ui/pro/home.dart:86` | `ai-bandeja.test.ts` «trae saludo, resumen, propuestas…»; Flutter «aprobar del mazo…» (falso) |
| «Por aprobar»: rutinas y dietas nuevas | hecho | API: `Inbox.drafts` (#54). La app los muestra en «Para retomar» (`ui/pro/home.dart:92`, `open_threads.dart:29`; `GET /api/ai/threads` en `api_pro.dart:182`) y los abre. Se descarta un hilo abierto desde ahí (#120) | `ai-bandeja.test.ts` «un borrador listo sin aprobar aparece…»; Flutter `hilos_abiertos_test` «Inicio muestra los hilos abiertos con lo que falta y abre el hilo», «la API: abiertos y esperando al cliente juntos…» |
| Cada propuesta trae el motivo en una línea | hecho | `routes/proposals.ts:140-186` / `proposal_screen.dart` | `ai-redaccion.test.ts` «el porqué de una propuesta…»; Flutter «abrir una propuesta: por qué…» |
| Se aprueba, se edita o se descarta | hecho | `routes/proposals.ts:87,109,121` / `proposal_screen.dart:167` | `ai-propuestas.test.ts` (aprobar, «descartar guarda el motivo…», «editar abre un hilo…»); Flutter: aprobar y descartar, no editar. «Editar a mano» → PR #121 |
| Atención: quien no entrena hace X días (7) | hecho | `inbox.ts:196` / `home.dart:99` | `ai-bandeja.test.ts` «trae saludo…» (`no_workout`) |
| Atención: quien no registra comidas (3 días) | hecho (#51) | `inbox.ts:203` | `ai-bandeja.test.ts` «"Necesitan atención" en la bandeja» |
| Atención: check-ins sin revisar | hecho (#77) | `inbox.ts:198`. «Revisar» abre la ficha del cliente (`home.dart:231`), y ahí se revisa con un comentario (`client_screen.dart:521`, `POST /api/checkins/:id/review`) | `ai-bandeja.test.ts` «comidas sin registrar, check-in sin revisar…»; `tracking.test.ts`; Flutter `inicio_resumen_test` ««Revisar» un check-in abre la ficha del cliente, no el chat», `ficha_cliente_test` «revisar: el comentario es obligatorio, se manda y la ficha cambia» |
| Atención: membresías por vencer | hecho (#51) | `inbox.ts:209` | `ai-bandeja.test.ts` «"Necesitan atención" en la bandeja» |
| Un resumen corto del día | hecho (#84) | API `inbox.ts:386`. La app lo muestra bajo el pedido (`home.dart:221`) | `ai-bandeja.test.ts` «resumen del día: concuerda…»; Flutter `inicio_resumen_test` «el resumen del día va bajo el pedido y cuenta personas…» |
| Crear con IA para un cliente | hecho | `routes/ai.ts:378` / `thread_screen.dart` | `ai-hilos.test.ts` «generar una rutina»; Flutter «de la idea al cliente…» (falso) |
| …para varios clientes | hecho (#82) | API `routes/ai.ts:366` (lote) / `thread_screen.dart:673`, `client_picker.dart` | `ai-cobertura.test.ts` «un hilo por cliente, sin repetir; cada uno con su borrador»; Flutter `crear_con_ia_test` ««Varios clientes»: se eligen dos o más y sale un hilo para cada uno…», «varios clientes: POST /api/ai/threads/batch con el pedido» |
| …como plantilla | hecho (#97, #99, #101) | API: rutinas y dietas sin cliente (`routes/ai.ts:411`, la dieta con una meta de referencia). En la app, «Sin cliente» o `/pro/hilo?nueva=plantilla` (`thread_screen.dart:1115`) | `ai-cobertura.test.ts` «genera, se guarda como plantilla y no avisa a nadie»; `plantilla-dieta.test.ts` (12); Flutter `plantilla_sin_cliente_test` «sin cliente en el pedido: «Sin cliente» la arma…», «una dieta sin cliente es una plantilla…» |
| Qué: rutina, dieta o ajuste | hecho (#78) | La API hace los tres. La app abre el ajuste del plan vigente, y sin plan ofrece armar uno (`thread_screen.dart:790`) | `ai-ajuste.test.ts` (4); Flutter `crear_con_ia_test` ««Ajusta la rutina de Sofía» abre un ajuste de su rutina (ya no «llega pronto»)», «el pedido de ajuste se entiende como ajuste…» |
| Contexto escrito | hecho | `routes/ai.ts:215` / `home.dart:112` | Flutter «de la idea al cliente…» |
| Contexto dictado por voz | hecho (#72) | `core/dictation.dart:9` (`DeviceDictation`, español del teléfono); `main.dart:42` lo usa en producción | Flutter `dictado_test` «sin permiso del micrófono…», «no te escuché…», «un teléfono sin dictado…», «los códigos de Android a lo que la hoja explica». El reconocimiento mismo es del teléfono |
| La IA muestra qué datos usa y cuáles faltan | hecho | `services/ai-generate.ts:138-172` / `hilo.dart:236,263` | `ai-hilos.test.ts` «con la ficha completa…», «sin ficha: la IA pregunta…» |
| Borrador con la explicación del porqué | hecho | `ai-generate.ts:252-287` / tarjeta del borrador | `ai-hilos.test.ts` «lesión de rodilla…» (`version.why`) |
| Editar conversando | hecho | `services/ai-chat.ts` | `ai-hilos.test.ts` «cambia X por Y», «dieta: kcal…», «"sin huevo"…» |
| Editar tocando | hecho | `routes/ai-drafts.ts:312,671` / `hilo.dart:856` | `ai-hilos.test.ts` «alternativas…», «poner a mano…»; Flutter «editar tocando…» |
| Aprobar y asignar | hecho | `routes/ai-approve.ts:93` / `assign_screen.dart` | `ai-hilos.test.ts` «aceptar las advertencias y aprobar…»; Flutter `assign_warnings_test` |
| Al aprobar, el cliente recibe un aviso | hecho (#61) | `routes/ai-approve.ts:291` | `ai-cobertura.test.ts` «rutina nueva: «Tienes una rutina nueva» con la nota; sin avisar si se pide» |
| Clientes: lista con estado (al día, atención, sin plan) | hecho (#58) | `GET /api/clients` trae `state` (`routes/clients.ts:37,49`, reglas de `inbox.ts:262`); la app lo usa (`api_pro.dart:78`) | `ai-bandeja.test.ts` «sin plan → atención → al día → propuesta, según quién mira; con filtro ?state=»; Flutter `pro_api_test` «Clientes: los cuatro de Karla con el estado que da la API», `ficha_cliente_test` «la lista usa el estado de la API…» |
| Ficha: la llena el cliente al aceptar la invitación | hecho | `services/profile.ts:83,88` / `ficha_screen.dart` | `cuentas-ficha.test.ts` «preguntas del servidor…»; Flutter «invitación por enlace: … responde su ficha» |
| Ficha: el profesional la ve y la completa | hecho (#112) | API `routes/profile.ts:190-223` / `ui/pro/client_ficha.dart:26`, `data/ficha_api.dart:72` | `cuentas-ficha.test.ts` «el profesional con acceso la ve, la completa…»; Flutter `ficha_cliente_pro_test` «en Clientes se ven sus molestias y se abre su ficha», «corrige un dato de su ficha», «el profesional da por resuelta la que confirmó…» |
| Progreso con resumen de la IA | hecho (#77) | `routes/tracking.ts:748` / `client_screen.dart:134,399`: resumen, peso, cargas y check-ins con la nota, todas las medidas y las fotos | `ai-bandeja.test.ts` «resumen de progreso…»; Flutter `ficha_cliente_test` «el check-in muestra la nota, todas las medidas, las fotos y el comentario ya dejado» |
| Invitar cliente por WhatsApp | hecho | `routes/team.ts:250` / `invite_sheet.dart` | `cuentas-ficha.test.ts` «sin correo: código corto, texto de WhatsApp…»; Flutter «Invitar cliente (API real)» |
| Mensajes: chat con cada cliente | hecho | `routes/tracking.ts:307-520` / `lists.dart` | `tracking.test.ts` «hilo entre cliente y su equipo…» |
| La IA sugiere la respuesta; el profesional la edita y la envía | hecho | `tracking.ts:609` / `lists.dart:383` | `ai-bandeja.test.ts` «solo con un mensaje del cliente sin responder…»; Flutter (falso) |
| Biblioteca: ejercicios | hecho (#68) | `routes/routines.ts:142` / `library_screen.dart:268`: lista, buscador y la ficha del ejercicio | Flutter `biblioteca_test` «un ejercicio abre su ficha: músculos, pasos y consejos…», «con la API: la ficha usa los pasos y consejos que trae /api/exercises» |
| Biblioteca: alimentos | hecho (#64) | API `routes/nutrition.ts:274` / `library_screen.dart:443`: buscador sin tildes y macros por porción | Flutter `biblioteca_test` «alimentos: busca sin tildes y muestra los macros de la porción que elijas»; `pro_api_test` «Biblioteca: los ejercicios del catálogo y los alimentos de a 30…» |
| Biblioteca: plantillas propias que la IA usa | hecho | La API parte de plantillas de rutina y de dieta (`routes/ai.ts:138-141`). La app las lista, las muestra y las usa como base (`library_screen.dart:463,689`). Se renombran (otra versión), se duplican, se borran (#117) y se editan a mano en la mesa de trabajo (#126) | `ai-hilos.test.ts` «partir de una plantilla» (2); `plantilla-dieta.test.ts`; `plantillas.test.ts`; `plantilla-editar.test.ts`; Flutter `biblioteca_test` «plantillas: rutinas y dietas, verlas y usar una como base en Crear con IA» |

## La app del cliente

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| Hoy: qué le toca | hecho | `routes/workouts.ts:120` (`/me/plan`) / `today/today_screen.dart` | `training.test.ts` «flujo completo»; Flutter «saludo, racha, entrenamiento del día…» |
| Entrenar: sesión guiada con registro de pesos y repeticiones | hecho | `workouts.ts:219,352,416` / `workout/session_screen.dart` | `training.test.ts` «flujo completo»; Flutter «series prellenadas, marcar hecha…» |
| Entrenar: temporizador | hecho | `session_screen.dart` | Flutter «series prellenadas…», `fx_test` «el reloj del descanso…» |
| Comer: plan del día | hecho | `nutrition.ts:502-542` / `food/food_tab.dart` | `nutrition.test.ts` «flujo completo…»; Flutter «intercambios con su cantidad…» |
| Comer: foto del plato con calorías | hecho | `nutrition.ts:559,639` / `food/photo_screen.dart` | `nutrition.test.ts` «analiza, confirma, redacta mensaje y respeta el tope diario (429)» |
| Progreso y check-in | hecho | `tracking.ts:62,91,180` / `progress_tab.dart`, `checkin_screen.dart` | `tracking.test.ts` «el cliente sube check-in con fotos…» |
| Mensajes con su profesional | hecho | `tracking.ts:307-520` / `messages_tab.dart` | `tracking.test.ts` «hilo entre cliente y su equipo…»; Flutter «el hilo llega en vivo…» |
| Pedir un cambio: la IA prepara la alternativa y el profesional la aprueba | hecho | `routes/change-requests.ts:25`, `services/change-requests.ts` / `today/change_request.dart` | `ai-pedidos.test.ts` «crea el pedido, avisa al profesional…», «al aprobar: cambio solo por hoy…» |
| Mientras espera, el cliente no ve la alternativa | hecho | La respuesta no trae la propuesta | `ai-pedidos.test.ts` (D1: claves exactas, `override` null) |
| Los reemplazos simples de equipo se aprueban solos si la organización lo activa (apagado por defecto) | hecho (#50) | API `change-requests.ts:547-575`, apagado por defecto (`schema.ts:118`). **No había interruptor** en el panel ni en la app | `ai-pedidos.test.ts` «D6: con el interruptor…». Ver «Arreglos» |

## La app del usuario directo

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| Ingreso «Quiero entrenar por mi cuenta» | hecho | `routes/onboarding.ts:105` / `auth/entry.dart`, `ficha/ficha_screen.dart` | Flutter `pro_test` «por mi cuenta: ficha guiada, filtro de salud…» |
| Cuestionario: objetivo, nivel, lesiones, equipo, días, preferencias y alergias | hecho | `services/profile.ts:582-605` | `cuentas-ficha.test.ts` «preguntas del servidor: … 6 al directo con el PAR-Q al final» |
| Filtro de salud PAR-Q | hecho (#49) | Se guarda y abre señales (`profile.ts:398`), pero la API **no exige el visto bueno**: `POST /api/me/coach/plan` arma el plan aunque esté en `needs_clearance`, contra el contrato (§2.4: 409 `NEEDS_CLEARANCE`). Solo lo frena la app | Ver «Arreglos» |
| La IA aplica los planes sin aprobación profesional | hecho | `services/coach.ts:189,1032` / `direct/coach_screen.dart` | `coach.test.ts` «genera rutina y dieta como directo, se aprueban solas…» |
| Progresiones prudentes | hecho | `services/coach-limits.ts:56-84` | `coach.test.ts` «dentro de los límites se aplica solo…», «límites como función pura» |
| No baja de un mínimo de calorías | hecho | `coach-limits.ts:93` (más un déficit máximo del 20 %) | `coach.test.ts` «límites como función pura» |
| No indica nada médico | hecho | `ai/author.ts:141` (términos vetados) | `ai-autor.test.ts` «… sin términos médicos» |
| Con dolor: no ajusta sola y recomienda un profesional | hecho | `coach.ts:786-850` | `coach.test.ts` «dolor: pausa lo que carga esa zona, bloquea y recomienda un profesional…», «señal de alarma» |
| Con una condición médica (un «sí» en el PAR-Q) | hecho | Sin visto bueno no arma el plan: `409 NEEDS_CLEARANCE` (`routes/coach.ts:83`, #49). Y si marca un «sí» cuando ya tiene plan, `coachApply` frena los ajustes automáticos hasta el visto bueno (#128) | `coach.test.ts` «con un «sí» y sin visto bueno no arma el plan (409 NEEDS_CLEARANCE); con el visto bueno, sí», «un «sí» marcado con el plan ya armado frena los ajustes solos…» |
| Con embarazo | hecho (#49) | Contado en el chat, bloquea todo (`coach.ts:798`). **Marcado en el PAR-Q no frena los ajustes de la dieta**, contra §2.4 («sin ajustes automáticos de dieta») | Ver «Arreglos» |
| Con una pérdida de peso muy rápida | hecho | `watcher.ts:402` y `coachApply` (`coach.ts:1108`) | `ai-revision.test.ts` «weight_fast abre la señal perdida_rapida», en un gym; `coach.test.ts` «pérdida rápida en el espacio personal…»: abre la señal y la dieta no cambia sola |
| El resto igual: Hoy, Entrenar, Comer y chat con la IA | hecho | `ui/shell.dart:40-44`, `/me/coach/*` | Flutter `catalog_test` «rutas: el directo tiene catálogo y entrenador…»; `coach.test.ts` «una pregunta: Luna responde…» |
| Progreso del directo | hecho (#76) | Pestaña Progreso en la barra del directo (`ui/shell.dart:44`) | Flutter `directo_test` «Progreso es pestaña; Buscar un profesional queda en Hoy» |
| Puerta a un profesional del catálogo | hecho | pestaña «Buscar», acción `open_catalog` | Flutter `catalog_test` «… dolor → pausa y catálogo por rodilla → contratar…» |

## Catálogo de profesionales

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| Aparecen los independientes que eligen aparecer | hecho | `services/pro-profiles.ts:60`, `PUT /api/me/pro-profile` / `pro/public_profile_screen.dart` | `catalogo.test.ts` «búsqueda: … oculto o sin cupo no aparece»; Flutter «perfil público: guardar visible…» |
| Aparecen los profesionales de un gym | hecho (#50) | Hace falta que el gym active `catalogEnabled`, y **no había interruptor** ni en el panel ni en la app | `catalogo.test.ts` (lo activa por base de datos). Ver «Arreglos» |
| Perfil: foto, especialidad, modalidad y zona | hecho | `pro-profiles.ts` / `catalog/profile_screen.dart` | `catalogo.test.ts` «búsqueda…»; Flutter «perfil y fila del catálogo…» |
| Perfil: idiomas | hecho (#64) | La API los guarda. La app los muestra (`catalog/profile_screen.dart:158`) y el profesional los elige (`public_profile_screen.dart:239`) | Flutter `catalogo_filtros_test` «el perfil dice en qué idiomas atiende», «el profesional elige sus idiomas en su perfil público…» |
| Estrellas de 1 a 5 y número de reseñas | hecho | `services/reviews.ts:372` / `profile_screen.dart` | `catalogo.test.ts` «puntuar tras 2 semanas…» |
| Clientes activos, tiempo de respuesta y cumplimiento medio | hecho (#61) | `reviews.ts:387`, cada noche (`jobs/daily.ts:13`) | `catalogo.test.ts` «números nocturnos: clientes activos asignados», «números nocturnos: mediana de respuesta a sus clientes y cumplimiento medio» |
| Sin precios | hecho | No hay campo de precio | `catalogo.test.ts` (no hay `price` ni `precio`); Flutter «… sin precio» |
| Filtros: objetivo, especialidad, modalidad, distrito y puntuación | hecho (#61, #64) | API `routes/catalog.ts:95-110` / `catalog/catalog_screen.dart:73,83` (especialidad y puntuación) | `catalogo.test.ts` «objetivo, especialidad, disciplina, modalidad, distrito, puntuación y texto»; Flutter `catalogo_filtros_test` «filtrar por especialidad y por puntuación…» |
| Filtro de disponibilidad | falta | No hay filtro. Solo aparecen los que reciben clientes (`acceptsClients`, `pro-profiles.ts:186`), y la app ya no manda `available` (#64) | `catalogo.test.ts` «búsqueda: … oculto o sin cupo no aparece» (solo lo de no recibir clientes) |
| Contratar: envía su ficha | hecho | `services/hire.ts:156` / `request_screen.dart` | `catalogo.test.ts` «pedir: una pendiente por persona…» |
| El profesional acepta y pasa a ser su cliente, con la regla de aprobación | hecho | `hire.ts:364,430` / `pro/requests_screen.dart` | `catalogo.test.ts` «aceptar con historial…»; Flutter «solicitud del catálogo: … aceptar…» |
| Su historial y su progreso van con él | hecho | `hire.ts:520-547` | `catalogo.test.ts` «aceptar con historial», «aceptar sin historial», «dejar y volver» |
| Puntúa solo quien fue cliente 2 semanas o más | hecho | `reviews.ts:27,181` | `catalogo.test.ts` «puntuar tras 2 semanas, una vez al mes…» |
| Estrellas y comentario, con nueva oportunidad cada mes | hecho | `reviews.ts:29,191` / `catalog/review_screen.dart` | Ídem (409 antes del mes) |
| El profesional puede responder | hecho | `POST /api/reviews/:id/reply` / `public_profile_screen.dart` | `catalogo.test.ts`; Flutter «… responder una reseña» |
| Moderación con ayuda de Jev | hecho | `reviews.ts:60`, `GET /api/admin/reviews`. La app ya reporta una reseña (`catalog/profile_screen.dart:182`, #64). El equipo de Rutina Club revisa la cola en el panel, en «Revisar reseñas» (`/revision-resenas`, #124) | `catalogo.test.ts` «moderación…»; Flutter `catalogo_filtros_test` «reportar una reseña: motivo, nota y enviar…» |
| Orden: puntuación, cumplimiento real, tiempo de respuesta y cercanía | hecho | `shared/catalog-score.ts`, `pro-profiles.ts:241` | `catalog-score.test.ts` (6); `catalogo.test.ts` «búsqueda: cercanía…» |
| Sin comisión | hecho | No hay cobro por contratación | — |

## El panel web

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| Solo para organizaciones: el dueño o un administrador de un gym ve Reportes y Equipo | hecho | API `services/reports.ts:30` / `lib/permissions.ts`, `routes/_app.tsx` | `cobro.test.ts` (403 al entrenador y al dueño de un espacio propio); `logic.test.ts`; e2e `panel.spec.ts` |
| El profesional de un gym entra solo a Inicio, que lo manda a la app | hecho | `components/app-home.tsx` | `panel.test.tsx` «entrenador o nutricionista: solo Inicio…»; e2e `reportes.spec.ts` «un entrenador no ve Reportes…» |
| Un cliente que entra al panel | hecho | Lo manda a `/crear-organizacion`, que le dice que lo suyo está en la app (`routes/crear-organizacion.tsx:198`) | `onboarding.test.tsx` «un cliente que entra al panel: le dice que lo suyo está en la app…» |
| Reportes: clientes activos | hecho | `services/reports.ts:132` / tarjeta «Usuarios activos» | `cobro.test.ts` «usuarios, cumplimiento…»; e2e `reportes.spec.ts` |
| Reportes: cumplimiento de rutinas | hecho | `reports.ts:69-130` y el gráfico de 8 semanas | Ídem; `panel.test.tsx` «cada barra dice hechas de planeadas…» |
| Reportes: cumplimiento de dietas | hecho (#57) | `services/reports.ts` › `dietComplianceByClient`: días con comidas sobre días con dieta vigente; tarjeta y columna «Dieta» | `cobro.test.ts` «cumplimiento de la dieta… y retención» |
| Reportes: retención | hecho (#57) | `services/reports.ts` › `retention`: de quienes usaron la app en todo el período anterior, cuántos la usan en este; tarjeta «Retención» | `cobro.test.ts` «cumplimiento de la dieta… y retención» |
| Reportes: carga de cada profesional | hecho | `reportsProfessionals` (clientes y sin entrenar 7 días) | `cobro.test.ts`; e2e `reportes.spec.ts` «…la tabla por profesional» |
| Reportes: rendimiento de cada profesional | hecho (#57) | Cumplimiento de entrenamiento de los que entrena y de dieta de los que alimenta, propuestas y tiempo hasta aprobar | Ídem |
| Equipo: invitar | hecho | `routes/team.ts:250` (reenviar `:397`, cancelar `:358`) / `invite-dialog.tsx` | `team.test.ts`; `forms.test.tsx`; e2e `invitacion-equipo.spec.ts` |
| Equipo: cambiar el rol | hecho | `team.ts:490` / `equipo.tsx` | `team.test.ts`; e2e «el dueño le cambia el rol» |
| Equipo: quitar | hecho | `team.ts:551` / `equipo.tsx` | `accounts.test.ts` «… sus clientes quedan sin asignar»; e2e «el dueño lo quita del equipo» |
| Equipo: asignar clientes a profesionales (API) | hecho | `PATCH /api/clients/:userId` `{ trainerId, nutritionistId }` (`routes/clients.ts:108`) | `cuentas-ficha.test.ts`; más el 403 y el 400 (ver «Arreglos») |
| Equipo: asignar clientes a profesionales (pantalla) | hecho (#53) | Panel › Equipo › «Clientes» (`components/team-clients.tsx`): asignar, reasignar y filtrar los sin asignar (`GET /api/clients?missing=`) | `asignar.test.ts`, `forms.test.tsx` «Asignar clientes», e2e `asignar-clientes.spec.ts` |
| Marca: nombre, logo y color | hecho | `routes/orgs.ts:148,190` / `routes/_app/marca.tsx` | `team.test.ts`; e2e `marca.spec.ts` (3), `panel.spec.ts` |
| Ajustes de la organización | hecho (#50) | Zona horaria, «todo el equipo ve a todos» y fotos por día. Faltaban el distrito, `catalogEnabled` y `autoApproveEquipmentSwaps`, y ninguna prueba guardaba los ajustes | Ver «Arreglos» |
| No se crean rutinas ni dietas en el panel | hecho | No hay rutas ni llamadas a `/api/routines` ni a `/api/diets` | e2e `panel.spec.ts` «…lo de clientes vive en la app» |
| Las rutas de crear planes avisan que se retiran (§13) | hecho (#50) | Solo `/api/dashboard` y `/api/billing/usage` llevaban `Deprecation: true` | Ver «Arreglos» |

## Entrada a la app

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| «Tengo una invitación» como cliente | hecho | `auth/entry.dart`, `/invitacion` / `routes/team.ts:370,385` | Flutter `widgets_test` «enlace de invitación…», «código a mano…»; `team.test.ts` |
| «Tengo una invitación» como miembro de un equipo | hecho (#74) | `ui/team/invitations.dart:13`; `GET /api/me/invitations` y aceptar (`data/repositories.dart:112,129`) | `team.test.ts` «mis invitaciones (aceptar dentro de la app)»; Flutter `invitaciones_test` «el sobre avisa, abre la invitación y al unirse entra a Gym Fuerza…» |
| «Soy entrenador o nutricionista» | hecho | `entry.dart` / `routes/onboarding.ts:32` | Flutter «soy entrenadora: su espacio…»; `catalogo.test.ts` «profesional independiente…» |
| «Tengo un gym» | hecho (#132) | `entry.dart` / `onboarding.ts:64`. Ya no pide el tamaño del equipo y pide el color de la marca (`brandColor`); sin elegir, va el de fábrica | Flutter `pro_test` «tengo un gym: nombre y distrito (sin preguntar el tamaño del equipo)» y «tengo un gym: elige el color de su marca y la API lo recibe» |
| «Quiero entrenar por mi cuenta» | hecho | `entry.dart` / `onboarding.ts:102` | Flutter «sin espacio no es un callejón…» |
| «Entrar» | hecho | `welcome.dart:104`, `entry.dart:1249` | Flutter «sin sesión da la bienvenida; entrar con la clave mala…» |

## Modelo de negocio

| Promesa | Estado | Dónde | Prueba |
|---|---|---|---|
| Se cobra por usuario de la app (por uso en el mes, sin montos) | hecho | `services/usage.ts`, `services/billing.ts` | `cobro.test.ts` «aceptar la invitación no cuenta; su primer pedido… sí», «cuenta por uso…»; sin `S/`, `amount`, `price` ni `monto` |
| La organización paga por los usuarios de su gym | hecho | `/api/billing/summary`, `/api/billing/users` | `cobro.test.ts` «cuenta por uso, reparte sin repetir…» |
| El independiente paga por los suyos | hecho | El mismo conteo en los espacios `trainer` / `pro/my_plan_screen.dart` | Flutter «Mi plan: solo el dueño; conteos sin montos» |
| El cliente de un profesional no paga | hecho (#49) | Al contratar por el catálogo sí se cumple. Pero **un directo que acepta una invitación** sigue con su espacio personal activo y cuenta también allí | Ver «Arreglos» |
| El directo paga su cupo | parcial | 14 días de prueba que arranca la API (#65). Al vencer: el plan sigue y el entrenador IA queda en pausa. La app tiene «Mi suscripción» (`ui/direct/subscription_screen.dart`, #76). Un pago recibido a mano se registra con `dist/pago-manual.js` (marca `paidUntil`, la suscripción pasa a `active`). Falta la pasarela: el botón lleva a rutinaclub.com | `coach.test.ts` «la prueba de 14 días la arranca la API…», «prueba vencida…»; `pago-manual.test.ts`; Flutter `directo_test` «Mi cuenta dice cuántos días de prueba quedan y abre Mi suscripción», «prueba vencida…» |
| Al contratar por el catálogo, el cupo pasa al profesional | hecho | `hire.ts:430` (`pausePersonal`) quita el mes del espacio personal y `hire.ts:512` deja que el profesional lo cuente desde su primer uso | `catalogo.test.ts` «aceptar con historial…» (lado personal) y «aceptar sin historial…»: su primer uso en el espacio de Karla lo cuenta una vez, como cliente del catálogo; `cobro.test.ts` «cuenta por uso…» |
| No hay montos | hecho | — | `cobro.test.ts` |

## Camino a producción

| Punto | Estado | Dónde | Prueba |
|---|---|---|---|
| `compose.prod.yaml`: Postgres, migraciones con catálogo, API en 127.0.0.1:3301 y túnel | hecho | `compose.prod.yaml`, `Dockerfile` | CI `docker`: arma el stack y responde `/api/health` |
| Migraciones 0000–0010 limpias sobre un Postgres vacío | hecho | `packages/db/drizzle` | Probado a mano sobre Postgres 18.6 vacío: 11 aplicadas, 201 ejercicios, 1631 alimentos y 12 grupos; una segunda corrida no cambia nada; `drizzle-kit generate` sin cambios pendientes. La CI lo comprueba desde #47 |
| La semilla demo no corre en producción | hecho (#47) | Antes solo lo evitaba que compose no pasa `--demo`. Ahora `seedDemo` y `seed/cli.ts --demo` fallan con `NODE_ENV=production` antes de tocar la base | `demo-and-ai.test.ts` «nunca en producción…»; CI `docker` «Producción sin demo» |
| La API no arranca en producción sin sus variables | hecho (#47) | `config.ts`: además de `BETTER_AUTH_SECRET`, ahora exige `WEB_ORIGIN` y `PUBLIC_API_URL` o `BETTER_AUTH_URL`. Antes arrancaba con localhost sin avisar | `client-ip.test.ts` «configuración de producción» |
| `infra/prod/.env.example` con todas las variables | hecho (#47) | Faltaban `AI_DAILY_GENERATIONS`, `AI_DAILY_COACH_MESSAGES` y `AI_RUN_CONCURRENCY` (tienen valor de fábrica), y `AI_MODE` en «no poner en producción» | — |
| Correo real | **bloquea abrir al público** | Listo desde #94: solo falta poner `SMTP_URL`. Sin ella, verificar el correo, restablecer la contraseña y las invitaciones por correo solo quedan en el log | `correo-smtp.test.ts` |
| Claves de la IA | parcial | Sin `OPENAI_API_KEY` y `TYPESAFE_API_KEY` todo va simulado. Es correcto para la CI, pero en producción hay que ponerlas | — |

---

## Arreglos (API y panel)

| PR | Qué arregla | Estado |
|---|---|---|
| #47 | La semilla demo no corre en producción; la API exige sus variables; la CI comprueba migraciones limpias sin personas; `.env.example` completo | integrado |
| #50 | En Ajustes del panel: el distrito, «Reemplazos simples de equipo, sin esperar» (D6, apagado de fábrica) y, solo para gyms, «Recibir clientes del catálogo». `Deprecation: true` en las rutas que se retiran (§13) | integrado |
| #49 | `409 NEEDS_CLEARANCE` en `POST /api/me/coach/plan`. Con un embarazo marcado, sin ajustes automáticos de la dieta. Al aceptar la invitación de un profesional, el espacio personal se pausa y deja de contar ese mes | integrado |
| #51 | Pruebas de «Necesitan atención» en `/api/ai/inbox` (`no_food_log`, `checkin_pending`, `membership_expiring`) | integrado |
| #55 | Regla 2 al generar: el último check-in (su peso calcula la dieta; cintura y nota) y los días con comidas en el contexto de la IA (`source: "registro"`) | integrado |
| #52 | Prueba del directo vencida: el plan sigue y se entrena; el entrenador IA queda en pausa (`409 SUBSCRIPTION_LAPSED`, sin ajustes del vigilante) | integrado |
| #53 | Equipo › Clientes: asignar y reasignar entrenador y nutricionista, y filtrar a los sin asignar (`GET /api/clients?missing=`) | integrado |
| #54 | «Por aprobar» con rutinas y dietas nuevas: `Inbox.drafts`, los hilos con un borrador listo sin aprobar | integrado |
| #56 | `GET /api/me/invitations`: las invitaciones por correo que esperan a la cuenta, para aceptarlas dentro de la app | integrado |
| #57 | Reportes: cumplimiento de la dieta y retención (API, panel y §12.1); cada cumplimiento por profesional con los clientes que atiende en esa parte | integrado |
| #58 | Estado en `GET /api/clients` (`propuesta`, `atencion`, `sin_plan`, `al_dia`) con las reglas de la bandeja, y filtro `?state=` | integrado |
| #60 | Regla 2, lo que faltaba: la tendencia del peso y los patrones de las comidas («Suele saltarse media tarde», «Cena tarde…») en el contexto de la IA, por reglas | integrado |
| #61 | Las pruebas que faltaban: leer el pedido, lote con éxito, hilo de plantilla, aviso al aprobar un hilo, `runWatcherTick`, filtros del catálogo y cifras nocturnas | integrado |
| #63 | `GET /api/foods?q=` sin tildes ni mayúsculas («platano» encuentra «Plátano») | integrado |
| #64 | App: biblioteca (alimentos de las Tablas Peruanas con macros por porción y plantillas, con «Usar como base en Crear con IA») y catálogo (filtros por especialidad y puntuación, idiomas, reportar reseña, sin `available`) | integrado |
| #65 | La prueba del directo la arranca la API al crear el espacio personal (y en espacios viejos, al primer uso del entrenador): antes nadie la iniciaba y `SUBSCRIPTION_LAPSED` nunca llegaba | integrado |

Todo lo de esta tabla está integrado. Ya se integraron la pantalla de moderación (#124), el vigilante con la cintura (#125), las plantillas a mano (#117, #126), la membresía y las notas por cliente en el panel (#123) y el freno del PAR-Q a los ajustes (#128). Falta el correo transaccional para abrir al público.

## Para la app (lista corta, por prioridad)

1. ~~**El dictado por voz real.**~~ Hecho en #72.
2. ~~**Aceptar en la app una invitación de equipo.**~~ Hecho en #74.
3. ~~**Volver a los borradores.**~~ Hecho en #75 («Para retomar» en Inicio) y #120 (descartar un hilo abierto).
4. ~~**Crear con IA completo:**~~ el ajuste del plan vigente (#78), para varios clientes (#82) y como plantilla, de rutina y de dieta (#97, #101).
5. ~~**La ficha del cliente desde Clientes.**~~ Hecho en #77 y #112 (verla, corregirla y notas del equipo).
6. ~~**Mostrar el resumen del día en Inicio.**~~ Hecho en #84.
7. **El alta del gym.** Ya no pide el tamaño del equipo, y desde #132 pide el color de la marca.
8. **El directo:**
   - ~~una pestaña o enlace a Progreso~~ (#76);
   - ~~la pantalla «Mi suscripción»~~ (#76); falta el pago, que hoy no marca nada en la API;
   - ~~mostrar el `409 NEEDS_CLEARANCE`~~ (#69; desde #115 se actualiza el filtro de salud en Mi ficha).
9. ~~**Check-ins en la app del profesional.**~~ Hecho en #77: revisarlos con un comentario y ver fotos y medidas.
10. ~~**Biblioteca.**~~ Hecho en #64 y #68. Las plantillas a mano (nombre, duplicar, borrar y editar) en #117 y #126.
11. ~~**Catálogo.**~~ Hecho en #64.
12. ~~**Pruebas sobre `FakeApi`** de Inicio, Clientes, Biblioteca, el hilo y aprobar.~~ Hecho en `test/pro_api_test.dart`, con respuestas reales de la API, incluidos Mensajes y la edición del borrador.

También integrados: «Editar a mano» desde una propuesta (#121) y las invitaciones de clientes sin aceptar en Clientes (#122).

## Decisiones (tomadas el 12 de diciembre; PRODUCTO.md ya actualizado)

| Tema | Hoy | Decisión |
|---|---|---|
| ¿El entrenador independiente tiene panel? | El documento dice que no. El panel le da Marca, Ajustes y Usuarios de tu cuenta, y la app no tiene dónde editar la marca | Tiene panel solo para Marca, Usuarios de su cuenta y Ajustes, sin Reportes de equipo |
| 194 ejercicios | El catálogo tiene 201 y el sitio ya dice 201 | El documento no fija números: salen de los datos (201 hoy) |
| 1631 alimentos «de las Tablas Peruanas» | 1615 son del INS/CENAN y 16 son recetas propias | Igual: salen de los datos (1615 INS/CENAN + 16 recetas) |
| Reemplazos simples (D6): segunda excepción a la regla 1 | Apagado de fábrica; solo por un día; nunca con riesgo | Segunda excepción de la regla de oro, apagada por defecto y activable por la organización |
| «Jev decide si un cliente necesita atención» | Son reglas fijas, sin Jev | Se documenta como reglas deterministas, no como modelo |
| Qué pasa al vencer la prueba del directo | Nada se bloquea | El plan sigue visible y se puede entrenar el último aprobado; el entrenador IA queda en pausa (sin chat ni ajustes) hasta suscribirse; no se borra nada; mensaje amable sin montos con «Seguir con mi entrenador IA» |
| El directo invitado por un profesional | Ahora se pausa su espacio personal (ver «Arreglos») | Igual que al contratar por el catálogo (#49) |
