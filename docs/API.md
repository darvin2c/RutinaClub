# Rutina Club — contrato de la API (v1)

API HTTP JSON en `apps/api` (Hono). Base: `http://localhost:8787`. Este documento es el contrato entre la API, el panel web (`apps/web`) y la app (`apps/mobile`). Cambiarlo exige actualizar este archivo en el mismo cambio.

## Convenciones

- JSON en `camelCase`. Fechas y horas en ISO 8601 con zona (`2026-12-08T13:24:00-05:00`); días como `YYYY-MM-DD` en la zona de la organización (por defecto `America/Lima`). Ids: texto (uuid v7 o los de Better Auth).
- Errores: `{"error": {"code": "not_found", "message": "Texto para la persona, en español"}}` con su estado HTTP (400 `invalid`, 401 `unauthenticated`, 403 `forbidden`, 404 `not_found`, 409 `conflict`, 413 `payload_too_large`, 429 `limit_reached`). Validación con zod: `code: "invalid"` y `details` con los campos. Los errores de `/api/auth/*` (Better Auth) llegan con el mismo formato, en español, y el código original en `error.reason` (p. ej. `INVALID_EMAIL_OR_PASSWORD`). Un 429 trae `Retry-After` (segundos).
- **Límites**: cuerpo JSON ≤ 1 MB; multipart ≤ 31 MB (hasta 3 imágenes de 10 MB). Más → 413.
- **Paginación**: las listas largas devuelven el arreglo de siempre y, si hay más, la cabecera `X-Next-Cursor`; la siguiente página se pide con `?cursor=<ese valor>` (mismo filtro). `limit` acotado por lista (ver cada una); fuera de rango o cursor inválido → 400. Excepción: `GET /api/notifications`, que devuelve `{ items, unreadCount, nextCursor }`.
- **Autenticación** (Better Auth en `/api/auth/*`):
  - Web: cookie de sesión (`credentials: "include"`, CORS con `WEB_ORIGIN`).
  - App: `Authorization: Bearer <token>` (plugin `bearer`). `POST /api/auth/sign-in/email` y `POST /api/auth/sign-up/email` (`{email, password, name}`) devuelven el token en la cabecera `set-auth-token` y en el cuerpo (`token`).
  - `POST /api/auth/sign-out`.
  - Límite de intentos (por correo y por IP): 5 contraseñas fallidas por correo cada 15 min; 10 cuentas nuevas por IP por hora; 3 correos de restablecer o verificar por correo por hora. Pasado el tope: 429 `"Demasiados intentos. Prueba de nuevo en N minutos."` con `Retry-After`. Con `AUTH_RATE_LIMIT=off` (solo si `NODE_ENV !== "production"`; en producción se ignora y queda una advertencia en el log) no hay topes: lo usa el e2e del panel.
- **Organización activa**: cabecera `X-Org-Id: <orgId>` en todo lo marcado 🏢. La API verifica la membresía en cada pedido (un id enviado por el cliente nunca autoriza por sí solo). Sin cabecera o sin membresía: 403.
- Permisos: ver la matriz al final. "Con acceso al cliente" = el propio cliente, `owner`/`admin`, o el `trainer`/`nutritionist` asignado (o cualquiera del equipo si `staffSeesAllClients`).
- Endpoints con `clientId`: si quien pide es `client`, `clientId` es opcional, por defecto él mismo, y si viene distinto → 403.
- Archivos: `multipart/form-data`, imágenes JPEG/PNG/WebP/HEIC ≤ 10 MB. Se sirven por `GET /api/files/:key` con la misma autenticación (no son públicos), salvo el logo, que es público (`/api/public/logos/:key`).

## Salud y públicos

- `GET /api/health` → `{"ok": true}`
- `GET /api/public/invitations/:id` → `{ id, email, role, status: "pending"|"accepted"|"expired"|"canceled", expiresAt, org: { name, kind, brand: Brand } }`
- `GET /api/public/logos/:key` → imagen.
- `GET|HEAD /api/public/exercise-3d/:key/:file` → archivos de la demostración 3D del ejercicio `key`: `front.mp4`, `side.mp4`, `front-vertical.mp4`, `side-vertical.mp4`, `mask-front.mp4`, `mask-side.mp4` (`video/mp4`) y `poster-front.png`, `poster-side.png` (`image/png`). Sin sesión, `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=31536000, immutable`, `ETag` (304 con `If-None-Match`) y `Range` de un solo tramo (`Accept-Ranges: bytes`; 206 con `Content-Range`; `If-Range`; rango imposible → 416 con `Content-Range: bytes */<tamaño>`). Nombre que no existe o raro → 404.

## Cuentas (Better Auth estándar)

El panel y la app usan los endpoints de Better Auth tal cual (el cliente oficial: `authClient.changePassword`, `revokeSessions`, `sendVerificationEmail`, `requestPasswordReset`/`resetPassword`, `deleteUser`). Correos en español con la marca de la organización más reciente de la persona (o la de Rutina Club).

- `POST /api/auth/request-password-reset` `{ email, redirectTo? }` → 200 siempre (no revela si la cuenta existe). El correo lleva `WEB_ORIGIN/restablecer?token=…`; vence en 1 hora.
- `POST /api/auth/reset-password` `{ token, newPassword }` → 200. Cierra todas las sesiones. Token usado o vencido → 400 `"El enlace no es válido o ya se usó. Pide uno nuevo."`.
- Verificar correo: llega al crear la cuenta. `POST /api/auth/send-verification-email` `{ email, callbackURL? }` lo reenvía. El enlace es `GET /api/auth/verify-email?token=…&callbackURL=WEB_ORIGIN/correo-verificado` (vence en 24 h). `GET /api/me` trae `user.emailVerified`.
- `POST /api/auth/change-password` `{ currentPassword, newPassword, revokeOtherSessions?: boolean }` → `{ token, user }` (con `revokeOtherSessions` el token anterior deja de servir: usar el nuevo). Contraseña actual mala → 400 `"La contraseña no es correcta."`.
- `POST /api/auth/revoke-sessions` `{}` → 200: cierra sesión en todos los dispositivos (incluido este).
- `GET /api/auth/list-sessions` → `[{ id, token, userAgent, ipAddress, createdAt, updatedAt, expiresAt }]`: sesiones abiertas. La actual es la de `GET /api/auth/get-session` (`session.id`). `POST /api/auth/revoke-session` `{ token }` cierra una; `POST /api/auth/revoke-other-sessions` `{}` cierra todas menos la actual. La app manda `User-Agent: RutinaClub/<versión> (Android <versión>; <modelo>)` (el panel también reconoce el antiguo `easyGym/`) para que la sesión se reconozca.
- `POST /api/auth/delete-user` `{ password }` → `{ success: true, message: "User deleted" }`. Sin `password` exige una sesión de menos de 1 día. Efecto:
  - Se borran nombre, correo, teléfono, foto de perfil, contraseña, sesiones, dispositivos, avisos, preferencias, fotos del cuerpo y de comidas, y fotos enviadas en mensajes. El correo queda libre para una cuenta nueva.
  - El historial (entrenamientos, comidas, medidas, mensajes de texto, rutinas y dietas que creó, revisiones) queda en cada organización a nombre de una cuenta anónima **"Cuenta eliminada"** (otro `id`, correo `@rutinaclub.invalid`). Como cliente queda `inactive`; como equipo sale de la organización y sus clientes quedan sin asignar.
  - Si es dueño de alguna organización → 409 `{ error: { code: "conflict", reason: "OWNS_ORGANIZATIONS", message: "Antes de eliminar tu cuenta, pasa la organización a otra persona o elimínala.", details: { orgs: [{ id, name }] } } }`. Primero `POST /api/orgs/current/transfer` o `DELETE /api/orgs/current`.
- `POST /api/auth/change-email` y `/api/auth/delete-user/*` (borrado por enlace de correo) no se usan → 404.

## Tipos comunes

```ts
type Role = "owner" | "admin" | "trainer" | "nutritionist" | "client"
type OrgKind = "gym" | "trainer"
type Brand = {
  color: string            // hex elegido, "#ff5a1f" (naranja Rutina Club) por defecto
  appTheme: "light" | "dark"
  logoUrl: string | null
  palette: { primary: string; fill: string; fillForeground: string; fillHover: string; soft: string; softForeground: string }   // modo claro
  paletteDark: { primary: string; fill: string; fillForeground: string; fillHover: string; soft: string; softForeground: string }
}
type Org = { id: string; name: string; kind: OrgKind; timezone: string; staffSeesAllClients: boolean; dailyPhotoLimit: number; brand: Brand }
type Person = { id: string; name: string; email: string; phone: string | null; image: string | null }
type ClientStatus = "active" | "inactive"
```

## Yo y organizaciones

- `GET /api/me` → `{ user: Person & { emailVerified: boolean, platformRole: "staff" | null }, memberships: [{ org: Org, role: Role, clientStatus: ClientStatus | null }] }`
- `PATCH /api/me` `{ name?, phone? }` → `Person`
- `PUT /api/me/photo` (multipart `file`, JPG/PNG/WebP/HEIC ≤ 10 MB) → `Person`. Se recorta cuadrada (512 px, JPEG) y reemplaza la anterior. `DELETE /api/me/photo` → `Person` con `image: null`.
- `GET /api/avatars/:userId/:file` → la foto (`image/jpeg`, `Cache-Control: private, max-age=31536000, immutable`: cada foto nueva tiene otra URL). La ve la persona y quien comparte alguna organización con ella; si no, 404. `Person.image` trae esta URL. Se borra al eliminar la cuenta.
- ~~`POST /api/orgs`~~ retirado (404): las organizaciones se crean con `POST /api/onboarding/gym` y `/professional` (docs/API-IA.md §2.2 y §13)
- 🏢 `GET /api/orgs/current` → `Org`
- 🏢 `PATCH /api/orgs/current` `{ name?, timezone?, staffSeesAllClients?, dailyPhotoLimit?, brandColor?, appTheme? }` → `Org` (owner/admin). `brandColor` inválido → 400.
- 🏢 `POST /api/orgs/current/logo` (multipart `file`) → `Org`; `DELETE /api/orgs/current/logo` → `Org`
- 🏢 `POST /api/orgs/current/transfer` `{ userId }` → `{ ok: true }` (solo owner). `userId` debe ser del equipo (no un cliente; si no → 404). Pasa a `owner` y quien la pasa queda `admin`.
- 🏢 `DELETE /api/orgs/current` `{ confirmName }` → 204 (solo owner). `confirmName` debe ser el nombre exacto (si no → 400). Borra todos los datos y archivos de la organización; el equipo y los clientes pierden el acceso y reciben un correo "<org> ya no está en Rutina Club".

## Invitaciones y equipo

- 🏢 `POST /api/invitations` `{ email, role }` → `{ invitation: Invitation, link: string | null }` (`link` solo fuera de producción). trainer/nutritionist solo pueden invitar `client`.
- 🏢 `GET /api/invitations` → `Invitation[]` (pendientes)
- 🏢 `DELETE /api/invitations/:id` → 204
- `GET /api/me/invitations` (autenticado, sin espacio) → `PublicInvitation[]`: las invitaciones por correo pendientes y vigentes para el correo de esta cuenta (sin importar mayúsculas), la más reciente primero. La app las muestra para aceptarlas sin abrir el correo.
- `POST /api/invitations/:id/accept` (autenticado; el correo de la cuenta debe coincidir) → `{ org: Org, role: Role }`
- 🏢 `GET /api/team` → `[{ person: Person, role, clientsCount }]` (equipo: todos menos `client`)
- 🏢 `PATCH /api/team/:userId` `{ role }` → 200 · `DELETE /api/team/:userId` → 204 (owner/admin; no al owner; desasigna sus clientes)

```ts
type Invitation = { id: string; email: string; role: Role; status: string; expiresAt: string; invitedBy: { id: string; name: string } }
```

## Clientes 🏢

- `GET /api/clients?status=active|inactive|expiring|all&q=&staffId=&limit=100&cursor=` → `ClientRow[]` (solo los visibles para quien pide; `limit` 1–500, por defecto 100; paginado con `X-Next-Cursor`)
- `GET /api/clients/:userId` → `ClientDetail` (el cliente puede pedir solo el suyo: así obtiene a su entrenador y nutricionista con teléfono para el botón de WhatsApp)
- `PATCH /api/clients/:userId` `{ status?, endsAt?, membershipEndsAt?, trainerId?, nutritionistId?, goal?, heightCm?, birthDate?, sex?, notes? }` → `ClientDetail` (owner/admin; trainer/nutritionist solo `goal`/`notes`/datos físicos de sus clientes). `notes` son del equipo: en `GET /api/clients/:userId` el propio cliente las recibe como `null`

```ts
type ClientRow = {
  person: Person; status: ClientStatus; endsAt: string | null; membershipEndsAt: string | null
  trainer: { id: string; name: string; phone: string | null } | null; nutritionist: { id: string; name: string; phone: string | null } | null
  routine: { id: string; name: string } | null; diet: { id: string; name: string } | null
  compliance: { workout: number | null; diet: number | null }   // 0..100, últimos 7 días
  lastWorkoutAt: string | null; lastFoodLogAt: string | null
}
type ClientDetail = ClientRow & { goal: string | null; heightCm: number | null; birthDate: string | null; sex: "f" | "m" | "x" | null; notes: string | null; latestCheckin: Checkin | null }
```

## Panel 🏢

- `GET /api/dashboard` → `{ activeClientsThisMonth, activeClientsPrevMonth, pendingCheckins, checkinsToday, workoutCompliance: number|null, dietCompliance: number|null, attention: [{ client: { id, name, image }, kind: "no_workout"|"no_food_log"|"membership_expiring"|"checkin_pending", detail: string, staffName: string|null }], team: { trainers, nutritionists, pendingInvitations } }`
- `GET /api/billing/usage?months=6` → `[{ month: "2026-12", activeClients: number }]` (owner/admin)

## Ejercicios 🏢

- `GET /api/exercises?q=&muscle=&equipment=` → `Exercise[]` (globales + de la organización)
- `POST /api/exercises` · `PATCH /api/exercises/:id` · `DELETE /api/exercises/:id` (solo los de la organización; owner/admin/trainer)
- `GET /api/exercises/:id/history?clientId=` → `{ record: { weightKg, reps, date } | null, sessions: [{ date, sets: [{ weightKg, reps }] }] }`

```ts
type Exercise = { id: string; orgId: string | null; name: string; primaryMuscle: string; secondaryMuscles: string[]; equipment: string; level: "principiante"|"intermedio"|"avanzado"; instructions: string[]; tips: string[]; mediaUrl: string | null; source: string; license: string
  demo3d: Demo3d | null }   // solo la biblioteca global, y solo con al menos un ángulo con video y póster
// Avatar 3D en video prerrenderizado, en bucle (`durationS` = un ciclo). Un video por ángulo de cámara.
// `muscles`: claves de músculo a resaltar (las de primaryMuscle), el principal primero.
// `verticalVideoUrl` (9:16) y `maskUrl` (máscara del cuerpo para resaltar músculos) son null si no existen.
type Demo3d = { durationS: number; muscles: string[]; angles: { name: "front" | "side"; videoUrl: string; verticalVideoUrl: string | null; maskUrl: string | null; posterUrl: string }[] }
```
Músculos (`primaryMuscle`): `pecho, espalda, hombros, biceps, triceps, antebrazos, abdomen, gluteos, cuadriceps, isquiotibiales, pantorrillas, aductores, cuerpo_completo, cardio`. Equipo: `barra, mancuernas, maquina, polea, peso_corporal, kettlebell, banda, banco, otro`.

## Rutinas 🏢

- `GET /api/routines?templates=true` → plantillas; `?clientId=` → la del cliente
- `POST /api/routines` `RoutineInput` → `Routine` · `GET /api/routines/:id` → `Routine` · `PUT /api/routines/:id` `RoutineInput` → `Routine` · `DELETE /api/routines/:id` → 204
- `POST /api/routines/:id/assign` `{ clientId, startDate }` → `Routine` (copia del cliente; reemplaza la activa anterior)
- Plantillas a mano, sin la IA: `PATCH /api/routines/:id` `{ name }` (de 1 a 120 caracteres; otro campo da 400; solo plantillas, y sube la versión) → `Routine` · `POST /api/routines/:id/duplicate` → `Routine` 201: una plantilla aparte, «… (copia)», con los días, su enfoque y su duración. Solo plantillas: duplicar el plan de un cliente da 400. Borrar una plantilla (`DELETE`) no cambia los planes que salieron de ella. owner/admin/trainer
- Editar a mano una plantilla en la mesa de trabajo: `POST /api/routines/:id/edit` o `POST /api/diets/:id/edit` → `{ thread: AiThread }` (201 nuevo, 200 si retoma el abierto sobre la misma versión). Es un hilo `adjust_*` sin cliente cuya versión 1 es la plantilla tal cual; se edita con `/api/ai/drafts/*` y al aprobarlo (`POST /api/ai/threads/:id/approve`) se guarda en el sitio: mismo id, otra versión. Los planes que ya salieron de ella no cambian. Una dieta solo con menú de ejemplo (sin alimentos de la tabla) da 400. Con el permiso de crear ese tipo de plan

```ts
type RoutineInput = { name: string; description?: string; isTemplate: boolean; days: { name: string; exercises: { exerciseId: string; sets: number; repsMin: number; repsMax: number; restSeconds: number; targetWeightKg?: number | null; notes?: string | null; durationS?: number | null }[] }[] }
type Routine = { id: string; name: string; description: string | null; isTemplate: boolean; clientId: string | null; startDate: string | null; createdBy: { id: string; name: string }
  days: { id: string; name: string; order: number; exercises: { id: string; order: number; exercise: Exercise; sets: number; repsMin: number; repsMax: number; restSeconds: number; targetWeightKg: number | null; notes: string | null }[] }[] }
```
Rutinas hechas con IA (`docs/API-IA.md` §4–5) suman `source: "ia" | "manual" | "legado"`, `version`, `approvedAt`; por día, `weekday` (1 = lunes) y `estMinutes` (se calcula en cada lectura con `estimateDayMinutes` de `@easygym/shared/ai/clinical` sobre lo que se entrena: sin lo pausado y con las series vigentes; es el mismo número del borrador y del porqué de la IA, y también vale para las rutinas hechas a mano); y por ejercicio, `durationS` (por tiempo: entonces `repsMin` y `repsMax` vienen en 0; al editar a mano, `RoutineInput` acepta `durationS` con las repeticiones en 0). Cada `PUT` de una rutina o dieta de un cliente sube `version`; lo que la IA había preparado sobre la anterior queda superado.

## Plan del cliente y entrenamientos 🏢

- `GET /api/me/plan` (cliente) → `{ routine: Routine | null, diet: Diet | null, nextDayId: string | null, streakDays: number, week: [{ date, workedOut: boolean }] }`
- `POST /api/workouts` `{ routineDayId }` → `Workout` (cliente)
- `GET /api/workouts?clientId=&limit=20&cursor=` → `Workout[]` (del más nuevo al más antiguo; `limit` 1–100; paginado con `X-Next-Cursor`)
- `GET /api/workouts/:id` → `Workout`
- `PUT /api/workouts/:id/sets` `{ sets: [{ routineExerciseId, setNumber, weightKg, reps, done }], replace? }` → `Workout` (cliente). Durante la sesión, o para corregir un entrenamiento ya terminado (aunque la membresía esté inactiva). Con `replace: true`, las series que no vienen se borran. Récords, racha y cumplimiento se calculan al leer, así que se recalculan solos.
- `DELETE /api/workouts/:id` → 204 (cliente, solo lo suyo; terminado o a medias, con sus series)
- `POST /api/workouts/:id/finish` → `Workout`

```ts
type Workout = { id: string; clientId: string; routineDayId: string; dayName: string; startedAt: string; finishedAt: string | null
  sets: { id: string; routineExerciseId: string; exerciseId: string; exerciseName: string; setNumber: number; weightKg: number | null; reps: number | null; done: boolean; previous: { weightKg: number|null; reps: number|null } | null }[] }
```

## Alimentos y dietas 🏢

- `GET /api/exchange-groups` → `[{ key, name }]` (cereales, verduras, frutas, lacteos, carnes, grasas, azucares, leguminosas…)
- `GET /api/foods?q=&group=&dishes=true&limit=50&cursor=` → `Food[]` (`q`: cada palabra debe aparecer, en cualquier orden; `limit` 1–200; paginado con `X-Next-Cursor`) · `POST /api/foods` → `Food` (de la organización)
- `GET /api/diets?templates=true` / `?clientId=` · `POST /api/diets` · `GET/PUT/DELETE /api/diets/:id` · `POST /api/diets/:id/assign` `{ clientId, startDate }` · `PATCH /api/diets/:id` `{ name }` · `POST /api/diets/:id/duplicate` (la copia conserva las comidas con sus alimentos y porciones) (mismo patrón que rutinas; owner/admin/nutritionist, y trainer si no hay nutricionista asignado)

```ts
type Food = { id: string; orgId: string | null; name: string; group: string; isDish: boolean; per100g: { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number | null }; portions: { label: string; grams: number }[]; source: string }
type DietInput = { name: string; isTemplate: boolean; kcalTarget: number; proteinG: number; carbsG: number; fatG: number; notes?: string; meals: { name: string; time: string /* "08:00" */; exchanges: Record<string, number>; exampleMenu?: string }[] }
type Diet = DietInput & { id: string; clientId: string | null; startDate: string | null; meals: (DietInput["meals"][number] & { id: string; order: number; items?: DietMealItem[]; totals?: Macros | null })[]
  source?: "ia" | "manual" | "legado"; version?: number; approvedAt?: string | null
  energy?: { method: string; bmr: number; tdee: number; adjustmentPct: number; label: string } | null
  totals?: Macros | null }   // dietas con IA: suma de los alimentos de la tabla
// Alimento de una comida (dietas con IA): macros guardados al aprobar (`gramos / 100 × tabla`). Las `legado` traen `exchanges` y `exampleMenu`.
type DietMealItem = { id: string; foodId: string; food: { name: string; group: string }; portion: { label: string; grams: number; count: number }; macros: Macros }
```

## Registro de comidas y foto del plato 🏢

- `GET /api/food-logs?clientId=&date=YYYY-MM-DD` → `{ date, entries: FoodLog[], totals: Macros, targets: Macros | null }`
- `POST /api/food-logs` `{ date, mealName, foodId, grams }` → `FoodLog` (cliente) · `DELETE /api/food-logs/:id` → 204
- `PATCH /api/food-logs/:id` `{ grams?, mealName? }` → `FoodLog` (cliente, solo lo suyo): corrige la cantidad o la comida; los macros se recalculan desde la tabla (si el alimento ya no está, se escalan los guardados). Al menos un campo.
- `GET /api/foods/:id` → `Food` (los generales o los del espacio; 404 si es de otro espacio)
- `POST /api/food-photos` (multipart `image`, `mealName`) → `PhotoAnalysis` (cliente; 429 sobre el tope diario)
- `POST /api/food-photos/:id/confirm` `{ foodId, portionFactor, mealName }` → `{ foodLog: FoodLog, totals: Macros, targets: Macros | null, message: string }` (`message` redactado por Luna, o por plantilla en modo simulado)

```ts
type Macros = { kcal: number; proteinG: number; carbsG: number; fatG: number }
type FoodLog = { id: string; date: string; mealName: string; food: { id: string; name: string }; grams: number; macros: Macros; source: "manual" | "photo"; photoUrl: string | null; createdAt: string }
type PhotoAnalysis = { id: string; provider: "jev" | "simulado"; imageUrl: string; hasFood: boolean
  candidates: { foodId: string; name: string; confidence: number }[]   // ordenados, el primero es el sugerido
  components: { name: string; confidence: number; box: { top: number; left: number; bottom: number; right: number } | null }[]  // 0..1 relativo a la imagen
  portion: { options: { label: string; factor: number; grams: number }[]; suggestedFactor: number; confidence: number }
  remainingToday: number }
```

## Seguimiento 🏢

- `GET /api/checkins?clientId=&pending=true` → `Checkin[]`
- `POST /api/checkins` (multipart: campo `data` JSON `{ date, weightKg?, bodyFatPct?, measurements?: { waistCm?, hipCm?, chestCm?, armCm?, thighCm? }, note? }` y hasta 3 `photos`) → `Checkin` (cliente)
- `POST /api/checkins/:id/review` `{ comment }` → `Checkin` (equipo con acceso)
- `PATCH /api/checkins/:id` → `Checkin` (cliente, solo lo suyo): JSON `{ date?, weightKg?, bodyFatPct?, measurements?, note?, keepPhotos? }` (`null` borra el dato; `measurements` reemplaza todas; `keepPhotos` son las `photoUrls` que se quedan) o multipart (`data` con ese JSON + `photos` nuevas); hasta 3 fotos entre las que quedan y las nuevas. El resumen de la IA se vuelve a escribir.
- `DELETE /api/checkins/:id` → 204 (cliente, solo lo suyo; borra también sus fotos)
- `GET /api/progress?clientId=` → `{ weight: [{ date, kg }], measurements: [{ date, ...medidas }], records: [{ exercise: { id, name }, weightKg, reps, date }], photos: [{ date, url, checkinId }] }`

```ts
type Checkin = { id: string; clientId: string; date: string; weightKg: number|null; bodyFatPct: number|null; measurements: Record<string, number>; photoUrls: string[]; note: string|null; review: { comment: string; by: { id: string; name: string }; at: string } | null }
```

## Mensajes 🏢

- `GET /api/threads` (equipo) → `[{ client: { id, name, image }, lastMessage: Message | null, unread: number }]` (`unread`: mensajes de otros que **quien pide** no leyó)
- `GET /api/threads/:clientId/messages?limit=50&cursor=` → `Message[]` en orden cronológico, la página más reciente primero; `X-Next-Cursor` trae la página anterior (más antigua). `?after=<iso>` → los posteriores a ese instante (sin cursor). `limit` 1–200. Cliente: su propio `clientId`.
- `POST /api/threads/:clientId/messages` JSON `{ body }` o multipart `body` + hasta 3 `photos` (≤ 10 MB c/u) → 201 `Message`. Texto ≤ 4000 caracteres; sin texto ni fotos → 400. Avisa (bandeja + push) a la otra parte: al cliente si escribe el equipo, y al equipo asignado si escribe el cliente.
- `POST /api/threads/:clientId/read` → 204. Marca leído hasta ahora para quien pide (y sus avisos de mensaje de ese hilo).
- **Tiempo real**: `GET /api/threads/:clientId/stream` → `text/event-stream` (SSE). Sesión por cookie o `Authorization`; organización por `X-Org-Id` o `?orgId=` (para `EventSource` del navegador, que no manda cabeceras). Eventos:
  - `ready` `{ clientId }` (con `retry: 3000`), al conectar.
  - `message` → `Message` (con `id:` del SSE = id del mensaje).
  - `read` → `ThreadRead`.
  - `closed` `{ message }` si la sesión terminó o se perdió el acceso; luego se cierra.
  - Latido (`: latido`) cada 25 s. Reconexión: `Last-Event-ID` (o `?lastEventId=`) reenvía los mensajes posteriores a ese id (hasta 200).

```ts
type Message = { id: string; author: { id: string; name: string; role: Role; image: string | null }; body: string /* puede venir vacío si solo hay fotos */
  photoUrls: string[]; readBy: { id: string; name: string; image: string | null }[] /* quienes, aparte del autor, ya lo leyeron */; createdAt: string }
type ThreadRead = { person: { id: string; name: string; image: string | null }; lastReadAt: string }
```

## Notificaciones

Sin 🏢: son de la persona en todas sus organizaciones (cada aviso trae su `org`).

- `POST /api/devices` `{ token, platform: "android"|"ios"|"web" }` → 201 `{ id, platform, createdAt }`. Token de FCM del teléfono; si ya estaba con otra persona (otra cuenta en el mismo teléfono) pasa a quien lo registra.
- `DELETE /api/devices/:token` → 204 (al cerrar sesión en el teléfono).
- `GET /api/me/notification-prefs` → `NotificationPrefs` (por defecto todo activo: entrenar 18:00, comidas 20:30, check-in lunes 09:00).
- `PUT /api/me/notification-prefs` `NotificationPrefs` (completo) → `NotificationPrefs`. Horas `HH:MM` en la zona de la organización; `weekday` 1 = lunes … 7 = domingo.
- `GET /api/notifications?limit=30&cursor=&unread=true&orgId=` → `{ items: AppNotification[], unreadCount: number, nextCursor: string | null }` (del más nuevo al más antiguo; `limit` 1–100; `orgId` filtra para el panel).
- `POST /api/notifications/read` `{ ids?: string[], orgId?: string }` → `{ unreadCount }` (sin `ids`: todos, o todos los de `orgId`).
- `GET /api/notifications/stream` → SSE: `ready`, `notification` (`AppNotification`), `inbox` (`{ changed: ("proposals" | "attention" | "day" | "hireRequests")[] }`, solo al equipo; `docs/API-IA.md` §6.4), `closed`; latido cada 25 s.

Eventos que generan aviso (bandeja + push si `prefs.push` y la categoría está activa):

| `kind` | A quién | Preferencia |
|---|---|---|
| `message` | la otra parte del hilo | `messages` |
| `checkin_submitted` | equipo asignado al cliente (o owner/admin si no hay) | `checkins` |
| `checkin_reviewed` | el cliente | `checkins` |
| `routine_assigned`, `routine_changed`, `diet_assigned`, `diet_changed` | el cliente (cambios a su copia, no a la plantilla) | `plan` |
| `workout_reminder` | cliente activo con rutina que no entrenó hoy ni completó la semana, a su hora | `workoutReminder` |
| `meal_reminder` | cliente activo con dieta y sin registros hoy, a su hora | `mealReminder` |
| `checkin_reminder` | cliente activo, el día y la hora elegidos | `weeklyCheckin` |
| `membership_expiring` | cliente y su equipo asignado + owner/admin, cuando faltan 7 días o menos para `membershipEndsAt` (entre 09:00 y 21:00) | `membership` |
| `ai_handoff` | profesional que recibe un hilo de IA («¿le aviso a Valeria?», `docs/API-IA.md` §4.3) | `plan` |
| `proposal_created` | equipo del cliente: el vigilante armó una propuesta (`data.proposalId`) | `plan` |
| `change_request_submitted` | profesional del cliente: llegó un pedido de cambio (`data.requestId`, `data.proposalId`) | `plan` |
| `change_request_decided` | cliente: su pedido se aprobó, se rechazó o venció (`data.status`) | `plan` |
| `plan_auto_adjusted` | profesional: un pedido de equipo se aplicó solo (D6) | `plan` |
| `risk_flag` | equipo del cliente: señal de alarma en lo que escribió. **No se puede apagar** | — |
| `hire_request` | profesional: alguien del catálogo quiere que lo atienda (`data.hireRequestId`; `docs/API-IA.md` §9.3) | `messages` |
| `hire_decided` | quien pidió: lo aceptaron o no (`data.status`, y `data.orgId` si aceptó) | `messages` |
| `review_received` | profesional: una reseña nueva publicada (`data.reviewId`) | `messages` |

Los recordatorios los revisa la API al iniciar y cada 5 minutos, en la zona horaria de cada organización; cada uno sale una sola vez por día (o por semana / por fecha de vencimiento). Push por FCM HTTP v1 con `FCM_SERVICE_ACCOUNT_JSON`; tokens que FCM da por muertos se borran. Sin esa variable los avisos quedan igual en la bandeja y el envío se escribe en el log.

```ts
type NotificationKind = "message" | "checkin_reviewed" | "checkin_submitted" | "routine_assigned" | "routine_changed" | "diet_assigned" | "diet_changed" | "workout_reminder" | "meal_reminder" | "checkin_reminder" | "membership_expiring" | "profile_requested" | "ai_handoff" | "proposal_created" | "change_request_submitted" | "change_request_decided" | "plan_auto_adjusted" | "risk_flag" | "hire_request" | "hire_decided" | "review_received"
type AppNotification = { id: string; kind: NotificationKind; title: string; body: string
  data: Record<string, string>   // para abrir la pantalla: clientId, checkinId, routineId, dietId…
  org: { id: string; name: string } | null; createdAt: string; readAt: string | null
  person: { id: string; name: string; image: string | null } | null   // de quién trata: quien escribió el mensaje, o el cliente (`data.clientId`) si no es quien lo recibe; si no, null
}
type NotificationPrefs = { push: boolean; messages: boolean; checkins: boolean; plan: boolean; membership: boolean
  workoutReminder: { enabled: boolean; time: string }; mealReminder: { enabled: boolean; time: string }
  weeklyCheckin: { enabled: boolean; weekday: number; time: string } }
```
Push FCM: `notification { title, body }` y `data` = `AppNotification.data` + `{ notificationId, kind, orgId }`.

## Catálogo de profesionales y reseñas

Contrato completo en `docs/API-IA.md` §9 (hasta que ese documento se funda aquí). Sin 🏢 salvo lo marcado:

- Perfil propio: `GET`/`PUT /api/me/pro-profile`. Buscar: `GET /api/catalog/professionals` (paginado), `GET /api/catalog/professionals/:userId` (con 3 reseñas), `GET …/:userId/reviews`.
- Contratar: `POST /api/catalog/professionals/:userId/requests`, `GET /api/me/hire-requests`, `POST /api/me/hire-requests/:id/cancel`; 🏢 `GET /api/hire-requests`, `GET /api/hire-requests/:id`, `POST /api/hire-requests/:id/accept` y `/reject`. Dejar al profesional: `POST /api/me/leave`.
- Reseñas: `GET /api/me/reviewable`, `POST /api/catalog/professionals/:userId/reviews`, `POST /api/reviews/:id/reply`, `POST /api/reviews/:id/report`. Plataforma (`user.platformRole = "staff"`): `GET /api/admin/reviews?status=held|published|removed` → `AdminReview[]` (paginado con `X-Next-Cursor`; retenidas que esperan a una persona primero), `POST /api/admin/reviews/:id/decide` `{ status: "published" | "removed", note }` (el porqué es obligatorio; resuelve sus reportes). En el panel: `/revision-resenas` (menú de la cuenta, «Revisar reseñas»; sin espacio propio se entra directo ahí).

## Matriz de permisos (resumen)

| Acción | owner | admin | trainer | nutritionist | client |
|---|---|---|---|---|---|
| Marca, ajustes, equipo, uso/cobro | ✔ | ✔ (no borra la org) | – | – | – |
| Pasar o eliminar la organización | ✔ | – | – | – | – |
| Invitar | todos los roles | todos menos owner | solo client | solo client | – |
| Ver clientes | todos | todos | asignados* | asignados* | solo sí mismo |
| Rutinas y ejercicios propios | ✔ | ✔ | ✔ | ver | ver la suya |
| Dietas y alimentos propios | ✔ | ✔ | ✔ si no hay nutricionista asignado | ✔ | ver la suya |
| Registrar entrenamientos, comidas, fotos, check-ins | – | – | – | – | ✔ |
| Revisar check-ins, mensajes | ✔ | ✔ | sus clientes* | sus clientes* | su hilo |

\* o todos si `staffSeesAllClients`.
