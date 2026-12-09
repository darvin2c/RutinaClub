# Rutina Club — especificación funcional

SaaS para gyms y entrenadores personales: asignar rutinas y dietas, registrar entrenamientos y comidas, y hacer seguimiento del progreso. Mercado inicial Perú (español, soles, `America/Lima`), diseñado para cualquier país (idioma, moneda y zona horaria por configuración).

Principio de producto: **lo necesario para funcionar bien, sin sobrecargar de funciones.**

## 1. Organizaciones y personas

- **Organización** = frontera de aislamiento. Dos tipos (`kind`): `gym` y `trainer` (entrenador independiente).
- **Usuario** = una sola identidad (un login) que puede pertenecer a varias organizaciones con una **membresía** por organización.
- Roles de membresía:
  - `owner`: dueño. Todo, incluida marca, equipo y plan.
  - `admin`: como el dueño, salvo borrar la organización o cambiar al dueño.
  - `trainer`: entrenador. Rutinas, ejercicios propios, seguimiento de sus clientes.
  - `nutritionist`: nutricionista. Dietas, alimentos propios, seguimiento de sus clientes.
  - `client`: cliente. Solo la app: ve lo suyo, registra entrenamientos, comidas y check-ins.
- Un entrenador de un gym puede tener además su propia organización `trainer` con otros clientes. Son organizaciones distintas: el gym nunca ve los clientes de la otra.
- Un cliente puede estar en varias organizaciones (su gym y un entrenador aparte). En la app elige la organización activa (selector arriba).
- **Visibilidad dentro de la organización**: `owner`/`admin` ven todos los clientes. `trainer` y `nutritionist` ven solo los clientes que tienen asignados, salvo que la organización active `staffSeesAllClients`.
- **Si un miembro del equipo se va** (se le quita la membresía): pierde todo acceso a la organización. Las rutinas, dietas y clientes quedan en la organización; sus clientes quedan sin asignar y se reasignan.
- **Si un cliente se va**: su membresía pasa a inactiva. Su historial (pesos, medidas, fotos, entrenamientos, comidas) se conserva en la organización y el cliente sigue pudiendo verlo desde la app mientras tenga cuenta (solo lectura).

### Invitaciones

- `owner`/`admin` invitan a cualquier rol. `trainer`/`nutritionist` pueden invitar solo `client` (y queda asignado a quien invita).
- La invitación lleva correo, rol y caduca en 7 días. Se acepta con el enlace (`/invitacion/:id` en la web). Si la persona no tiene cuenta, la crea en ese mismo paso. Al aceptar, la app y el panel ya muestran esa organización.
- Sin SMTP configurado, el enlace se escribe en el log de la API y también se devuelve en la respuesta de crear invitación (solo cuando `NODE_ENV !== "production"`), para poder probar.

## 2. Cliente activo y cobro

- La organización marca a cada cliente como `active` o `inactive`. Al pasar a `inactive` puede indicar una fecha (`endsAt`): sigue activo hasta esa fecha (plazo para cancelar).
- **Cliente activo en un mes** = tuvo estado activo al menos un día de ese mes (calendario de `America/Lima`). Se registra en `client_active_month (org_id, client_user_id, month)` cada vez que un cliente está activo (al activar, y un proceso diario que marca a los activos). Esa tabla es la base del cobro.
- Rutina Club cobra a la organización por cliente activo al mes. **El precio no se fija en la app**: se integra después con el admin de sallca ("la app cuenta, el admin cobra"). El MVP solo muestra el conteo y un texto "Precio según tu plan".
- El cobro de la organización a sus clientes queda fuera: lo maneja cada organización. Solo se guarda `membershipEndsAt` opcional del cliente para avisar "por vencer".

## 3. Ejercicios

- Biblioteca global (sembrada por Rutina Club, `orgId = null`) + ejercicios propios de cada organización.
- Campos: nombre (es), músculo principal, secundarios, equipo, nivel, instrucciones (lista de pasos en español), consejos, `mediaUrl` (opcional, video/imagen) y `source`/`license` (procedencia).
- **Demostración con avatar 3D** (no personas reales): cada ejercicio de la biblioteca tiene su animación 3D (glTF/GLB) que la app muestra en vivo, se puede girar, pausar y ver a menor velocidad, y resalta los músculos trabajados. Fuentes con licencia libre: vladokuskov/tenset (CC BY 4.0, cuerpo MPFB2 CC0), s1n7ax/openrep (datos CC0). Nada de ExerciseDB ni personas reales.
- **Licencias**: no usar textos ni imágenes de ExerciseDB, Gym visual, free-exercise-db, exercises.json ni MuscleWiki. Los textos del seed los escribe Rutina Club (propios).

## 4. Rutinas

- **Rutina** (plantilla o asignada): nombre, descripción, días. Cada **día** tiene ejercicios ordenados con series, rango de repeticiones, descanso (s), peso objetivo opcional y nota.
- Se asigna a un cliente con fecha de inicio. Un cliente tiene como máximo una rutina activa por organización. Asignar una plantilla crea una copia para el cliente (editar la copia no cambia la plantilla).
- **Entrenamiento** (sesión): el cliente elige un día, registra por serie peso y repeticiones reales, y la marca hecha. Se guarda inicio y fin. Récord personal por ejercicio = mayor peso con al menos 1 repetición.
- **Cumplimiento de rutina** (semana): sesiones terminadas / días de la rutina por semana.

## 5. Dietas

Modelo pensado como trabaja un nutricionista en Perú (calorías y macros + porciones por grupo de intercambio + menú de ejemplo):

- **Plan de dieta**: nombre, meta de kcal, proteína/carbohidratos/grasas (g), notas, y **comidas** (Desayuno, Media mañana, Almuerzo, Media tarde, Cena…) con hora, porciones por grupo de intercambio (`{ "cereales": 2, "carnes": 1, … }`) y menú de ejemplo (texto).
- Se asigna a un cliente como las rutinas (copia, una activa por organización).
- **Alimentos**: tabla global sembrada desde las *Tablas Peruanas de Composición de Alimentos 2023* (INS/CENAN; reproducción permitida citando la fuente: "Fuente: INS/CENAN, Tablas Peruanas de Composición de Alimentos 2023"), por 100 g: kcal, proteína, carbohidratos, grasas, fibra; grupo; y platos preparados (lomo saltado, ají de gallina…). Cada alimento tiene porciones caseras (`1 taza = 160 g`, `1 plato = 350 g`…). Las organizaciones pueden crear alimentos propios.
- **Registro de comida**: alimento + gramos (o porción) + comida del día. Se calculan kcal y macros desde la tabla. **Ningún número nutricional sale de un modelo de IA.**
- **Cumplimiento de dieta** (día): días con registro dentro de ±10 % de la meta de kcal / días con plan.

## 6. Foto del plato (IA)

Roles fijos de los modelos:
- **Jev (TypeSafe AI)** clasifica: ¿hay comida?, qué plato (Choice entre el catálogo de platos/alimentos, hasta 255 opciones; si hay más, en dos niveles: grupo y luego plato), qué componentes, y la porción en medidas caseras (Choice entre `medio`, `1`, `1½` …), con su confianza.
- **GPT-6 Luna (OpenAI, `gpt-6-luna`)** responde: redacta el mensaje breve al cliente con el resultado ya confirmado y su avance del día.
- Las calorías y macros salen de la tabla de alimentos.

Flujo: el cliente sube la foto → la API la normaliza (JPEG, lado mayor ≤1568 px, rotación EXIF corregida) → Jev → la app muestra plato, alternativas y porción con la confianza → **el cliente confirma o corrige** → se crea el registro de comida → Luna redacta el mensaje.

- Tope: **6 fotos por cliente por día** (configurable). Sobre el tope, responde `429` con el mensaje.
- Sin `TYPESAFE_API_KEY` u `OPENAI_API_KEY` se usa un proveedor **simulado** que devuelve resultados deterministas y la respuesta lo indica (`provider: "simulado"`); la app muestra "Modo demostración".
- La foto se guarda privada (solo el cliente y su equipo con acceso).

## 7. Seguimiento

- **Check-in**: fecha, peso (kg), % grasa opcional, medidas opcionales (cintura, cadera, pecho, brazo, muslo en cm), hasta 3 fotos, nota. El equipo lo revisa y deja un comentario (queda `reviewedAt`).
- **Progreso** en la app: peso en el tiempo, medidas, fotos por fecha, récords.
- **Mensajes**: un hilo por cliente y organización entre el cliente y su equipo asignado (texto; fotos opcionales). Tiempo real (SSE o WebSocket) con reconexión; fotos en el chat; leído/no leído. Botón "Escribir por WhatsApp" si el miembro del equipo tiene teléfono.
- **Necesitan atención** (panel, reglas simples, sin IA): no entrena hace ≥7 días; no registra comidas hace ≥5 días (si tiene dieta); membresía vence en ≤7 días; check-in sin revisar.

## 8. Marca de la organización

- Nombre visible, logo (imagen), **color de marca** (cualquier hex) y **fondo de la app** (`light`/`dark`).
- La paleta se calcula como en sallca (`brandPalette`, ADR 0162 de sallca): `fill` (botones, con su letra), `primary` (texto, enlaces, foco: 4,5:1), `soft`/`softForeground` (seleccionado). El color va solo en lo que se actúa; grises, estados y nombres no cambian. Ver `docs/DESIGN.md`.
- La app del cliente toma marca y fondo de la organización activa.

## 9. Notificaciones

Push (Firebase Cloud Messaging) a la app y aviso en el panel: mensaje nuevo, check-in revisado, rutina o dieta asignada/cambiada, recordatorio de entrenar y de registrar comidas (hora configurable por el cliente), check-in semanal, membresía por vencer. Preferencias por persona. Correo transaccional: invitación, restablecer contraseña, verificación de correo.

## 10. Cuentas

Restablecer contraseña y verificar correo por enlace; cambiar contraseña; cerrar sesión en todos los dispositivos; eliminar cuenta (requisito de Google Play), conservando el historial anonimizado en la organización.

## 11. Fuera de alcance por decisión del dueño

Cobro a las organizaciones (lo hace el admin de sallca: "la app cuenta, el admin cobra"), reservas de clases, control de asistencia, venta directa B2C con entrenador IA (producto posterior).
