# easyGym — contrato de la API (v1)

API HTTP JSON en `apps/api` (Hono). Base: `http://localhost:8787`. Este documento es el contrato entre la API, el panel web (`apps/web`) y la app (`apps/mobile`). Cambiarlo exige actualizar este archivo en el mismo cambio.

## Convenciones

- JSON en `camelCase`. Fechas y horas en ISO 8601 con zona (`2026-12-08T13:24:00-05:00`); días como `YYYY-MM-DD` en la zona de la organización (por defecto `America/Lima`). Ids: texto (uuid v7 o los de Better Auth).
- Errores: `{"error": {"code": "not_found", "message": "Texto para la persona, en español"}}` con su estado HTTP (400 `invalid`, 401 `unauthenticated`, 403 `forbidden`, 404 `not_found`, 409 `conflict`, 429 `limit_reached`). Validación con zod: `code: "invalid"` y `details` con los campos.
- **Autenticación** (Better Auth en `/api/auth/*`):
  - Web: cookie de sesión (`credentials: "include"`, CORS con `WEB_ORIGIN`).
  - App: `Authorization: Bearer <token>` (plugin `bearer`). `POST /api/auth/sign-in/email` y `POST /api/auth/sign-up/email` (`{email, password, name}`) devuelven el token en la cabecera `set-auth-token` y en el cuerpo (`token`).
  - `POST /api/auth/sign-out`.
- **Organización activa**: cabecera `X-Org-Id: <orgId>` en todo lo marcado 🏢. La API verifica la membresía en cada pedido (un id enviado por el cliente nunca autoriza por sí solo). Sin cabecera o sin membresía: 403.
- Permisos: ver la matriz al final. "Con acceso al cliente" = el propio cliente, `owner`/`admin`, o el `trainer`/`nutritionist` asignado (o cualquiera del equipo si `staffSeesAllClients`).
- Endpoints con `clientId`: si quien pide es `client`, `clientId` es opcional, por defecto él mismo, y si viene distinto → 403.
- Archivos: `multipart/form-data`, imágenes JPEG/PNG/WebP/HEIC ≤ 10 MB. Se sirven por `GET /api/files/:key` con la misma autenticación (no son públicos), salvo el logo, que es público (`/api/public/logos/:key`).

## Salud y públicos

- `GET /api/health` → `{"ok": true}`
- `GET /api/public/invitations/:id` → `{ id, email, role, status: "pending"|"accepted"|"expired"|"canceled", expiresAt, org: { name, kind, brand: Brand } }`
- `GET /api/public/logos/:key` → imagen.

## Tipos comunes

```ts
type Role = "owner" | "admin" | "trainer" | "nutritionist" | "client"
type OrgKind = "gym" | "trainer"
type Brand = {
  color: string            // hex elegido, "#2563eb" por defecto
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

- `GET /api/me` → `{ user: Person, memberships: [{ org: Org, role: Role, clientStatus: ClientStatus | null }] }`
- `PATCH /api/me` `{ name?, phone? }` → `Person`
- `POST /api/orgs` `{ name, kind }` → `Org` (quien la crea queda `owner`)
- 🏢 `GET /api/orgs/current` → `Org`
- 🏢 `PATCH /api/orgs/current` `{ name?, timezone?, staffSeesAllClients?, dailyPhotoLimit?, brandColor?, appTheme? }` → `Org` (owner/admin). `brandColor` inválido → 400.
- 🏢 `POST /api/orgs/current/logo` (multipart `file`) → `Org`; `DELETE /api/orgs/current/logo` → `Org`

## Invitaciones y equipo

- 🏢 `POST /api/invitations` `{ email, role }` → `{ invitation: Invitation, link: string | null }` (`link` solo fuera de producción). trainer/nutritionist solo pueden invitar `client`.
- 🏢 `GET /api/invitations` → `Invitation[]` (pendientes)
- 🏢 `DELETE /api/invitations/:id` → 204
- `POST /api/invitations/:id/accept` (autenticado; el correo de la cuenta debe coincidir) → `{ org: Org, role: Role }`
- 🏢 `GET /api/team` → `[{ person: Person, role, clientsCount }]` (equipo: todos menos `client`)
- 🏢 `PATCH /api/team/:userId` `{ role }` → 200 · `DELETE /api/team/:userId` → 204 (owner/admin; no al owner; desasigna sus clientes)

```ts
type Invitation = { id: string; email: string; role: Role; status: string; expiresAt: string; invitedBy: { id: string; name: string } }
```

## Clientes 🏢

- `GET /api/clients?status=active|inactive|expiring|all&q=&staffId=` → `ClientRow[]` (solo los visibles para quien pide)
- `GET /api/clients/:userId` → `ClientDetail` (el cliente puede pedir solo el suyo: así obtiene a su entrenador y nutricionista con teléfono para el botón de WhatsApp)
- `PATCH /api/clients/:userId` `{ status?, endsAt?, membershipEndsAt?, trainerId?, nutritionistId?, goal?, heightCm?, birthDate?, sex?, notes? }` → `ClientDetail` (owner/admin; trainer/nutritionist solo `goal`/`notes`/datos físicos de sus clientes)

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

- `GET /api/dashboard` → `{ activeClientsThisMonth, activeClientsPrevMonth, pendingCheckins, checkinsToday, workoutCompliance: number|null, dietCompliance: number|null, attention: [{ client: { id, name }, kind: "no_workout"|"no_food_log"|"membership_expiring"|"checkin_pending", detail: string, staffName: string|null }], team: { trainers, nutritionists, pendingInvitations } }`
- `GET /api/billing/usage?months=6` → `[{ month: "2026-12", activeClients: number }]` (owner/admin)

## Ejercicios 🏢

- `GET /api/exercises?q=&muscle=&equipment=` → `Exercise[]` (globales + de la organización)
- `POST /api/exercises` · `PATCH /api/exercises/:id` · `DELETE /api/exercises/:id` (solo los de la organización; owner/admin/trainer)
- `GET /api/exercises/:id/history?clientId=` → `{ record: { weightKg, reps, date } | null, sessions: [{ date, sets: [{ weightKg, reps }] }] }`

```ts
type Exercise = { id: string; orgId: string | null; name: string; primaryMuscle: string; secondaryMuscles: string[]; equipment: string; level: "principiante"|"intermedio"|"avanzado"; instructions: string[]; tips: string[]; mediaUrl: string | null; source: string; license: string }
```
Músculos (`primaryMuscle`): `pecho, espalda, hombros, biceps, triceps, antebrazos, abdomen, gluteos, cuadriceps, isquiotibiales, pantorrillas, aductores, cuerpo_completo, cardio`. Equipo: `barra, mancuernas, maquina, polea, peso_corporal, kettlebell, banda, banco, otro`.

## Rutinas 🏢

- `GET /api/routines?templates=true` → plantillas; `?clientId=` → la del cliente
- `POST /api/routines` `RoutineInput` → `Routine` · `GET /api/routines/:id` → `Routine` · `PUT /api/routines/:id` `RoutineInput` → `Routine` · `DELETE /api/routines/:id` → 204
- `POST /api/routines/:id/assign` `{ clientId, startDate }` → `Routine` (copia del cliente; reemplaza la activa anterior)

```ts
type RoutineInput = { name: string; description?: string; isTemplate: boolean; days: { name: string; exercises: { exerciseId: string; sets: number; repsMin: number; repsMax: number; restSeconds: number; targetWeightKg?: number | null; notes?: string | null }[] }[] }
type Routine = { id: string; name: string; description: string | null; isTemplate: boolean; clientId: string | null; startDate: string | null; createdBy: { id: string; name: string }
  days: { id: string; name: string; order: number; exercises: { id: string; order: number; exercise: Exercise; sets: number; repsMin: number; repsMax: number; restSeconds: number; targetWeightKg: number | null; notes: string | null }[] }[] }
```

## Plan del cliente y entrenamientos 🏢

- `GET /api/me/plan` (cliente) → `{ routine: Routine | null, diet: Diet | null, nextDayId: string | null, streakDays: number, week: [{ date, workedOut: boolean }] }`
- `POST /api/workouts` `{ routineDayId }` → `Workout` (cliente)
- `GET /api/workouts?clientId=&limit=20` → `Workout[]`
- `GET /api/workouts/:id` → `Workout`
- `PUT /api/workouts/:id/sets` `{ sets: [{ routineExerciseId, setNumber, weightKg, reps, done }] }` → `Workout` (cliente, sesión abierta)
- `POST /api/workouts/:id/finish` → `Workout`

```ts
type Workout = { id: string; clientId: string; routineDayId: string; dayName: string; startedAt: string; finishedAt: string | null
  sets: { id: string; routineExerciseId: string; exerciseId: string; setNumber: number; weightKg: number | null; reps: number | null; done: boolean; previous: { weightKg: number|null; reps: number|null } | null }[] }
```

## Alimentos y dietas 🏢

- `GET /api/exchange-groups` → `[{ key, name }]` (cereales, verduras, frutas, lacteos, carnes, grasas, azucares, leguminosas…)
- `GET /api/foods?q=&group=&dishes=true&limit=50` → `Food[]` · `POST /api/foods` → `Food` (de la organización)
- `GET /api/diets?templates=true` / `?clientId=` · `POST /api/diets` · `GET/PUT/DELETE /api/diets/:id` · `POST /api/diets/:id/assign` `{ clientId, startDate }` (mismo patrón que rutinas; owner/admin/nutritionist, y trainer si no hay nutricionista asignado)

```ts
type Food = { id: string; orgId: string | null; name: string; group: string; isDish: boolean; per100g: { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number | null }; portions: { label: string; grams: number }[]; source: string }
type DietInput = { name: string; isTemplate: boolean; kcalTarget: number; proteinG: number; carbsG: number; fatG: number; notes?: string; meals: { name: string; time: string /* "08:00" */; exchanges: Record<string, number>; exampleMenu?: string }[] }
type Diet = DietInput & { id: string; clientId: string | null; startDate: string | null; meals: (DietInput["meals"][number] & { id: string; order: number })[] }
```

## Registro de comidas y foto del plato 🏢

- `GET /api/food-logs?clientId=&date=YYYY-MM-DD` → `{ date, entries: FoodLog[], totals: Macros, targets: Macros | null }`
- `POST /api/food-logs` `{ date, mealName, foodId, grams }` → `FoodLog` (cliente) · `DELETE /api/food-logs/:id` → 204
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
- `GET /api/progress?clientId=` → `{ weight: [{ date, kg }], measurements: [{ date, ...medidas }], records: [{ exercise: { id, name }, weightKg, reps, date }], photos: [{ date, url, checkinId }] }`

```ts
type Checkin = { id: string; clientId: string; date: string; weightKg: number|null; bodyFatPct: number|null; measurements: Record<string, number>; photoUrls: string[]; note: string|null; review: { comment: string; by: { id: string; name: string }; at: string } | null }
```

## Mensajes 🏢

- `GET /api/threads` (equipo) → `[{ client: { id, name }, lastMessage: Message | null, unread: number }]`
- `GET /api/threads/:clientId/messages?after=<iso>` → `Message[]` (cliente: su propio `clientId`)
- `POST /api/threads/:clientId/messages` `{ body }` → `Message`
- `POST /api/threads/:clientId/read` → 204

```ts
type Message = { id: string; author: { id: string; name: string; role: Role }; body: string; createdAt: string }
```

## Matriz de permisos (resumen)

| Acción | owner | admin | trainer | nutritionist | client |
|---|---|---|---|---|---|
| Marca, ajustes, equipo, uso/cobro | ✔ | ✔ (no borra la org) | – | – | – |
| Invitar | todos los roles | todos menos owner | solo client | solo client | – |
| Ver clientes | todos | todos | asignados* | asignados* | solo sí mismo |
| Rutinas y ejercicios propios | ✔ | ✔ | ✔ | ver | ver la suya |
| Dietas y alimentos propios | ✔ | ✔ | ✔ si no hay nutricionista asignado | ✔ | ver la suya |
| Registrar entrenamientos, comidas, fotos, check-ins | – | – | – | – | ✔ |
| Revisar check-ins, mensajes | ✔ | ✔ | sus clientes* | sus clientes* | su hilo |

\* o todos si `staffSeesAllClients`.
