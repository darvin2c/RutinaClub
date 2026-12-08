# Tarea 01 — API y base de datos (`apps/api`, `packages/db`)

Implementa **todo** `docs/API.md`.

- Stack (igual que sallca): Hono sobre Node (`@hono/node-server`), Better Auth (email+contraseña, plugin `bearer` para la app, plugin `organization` opcional — puedes usar tus propias tablas de membresía si es más simple, pero el login es Better Auth), Drizzle ORM, zod, Postgres.
- **Base de datos sin Docker**: si `DATABASE_URL` está vacío, usa **PGlite** (`@electric-sql/pglite`, archivo en `.data/pglite`) con el driver `drizzle-orm/pglite`; si hay `DATABASE_URL`, `postgres-js`. Mismas migraciones (drizzle-kit) para ambos.
- Aislamiento por organización: toda consulta de datos de la organización filtra por `org_id` tomado de la membresía verificada (cabecera `X-Org-Id`). Escribe un middleware que resuelva `{ user, org, role, clientScope }` y helpers para "clientes visibles". Si usas Postgres real, añade RLS es opcional; el filtro en la API es obligatorio.
- `packages/db`: esquema, migraciones, `seed` (lee los JSON de `packages/db/seed/data/`, que produce la tarea 02 — mientras no estén, usa un JSON mínimo de prueba en `packages/db/seed/fixtures/`), y un **seed de demostración** (`pnpm db:seed --demo`): organización gym "Gym Titan" (color `#2563eb`) con dueño `dueno@demo.pe`, entrenadores `diego@demo.pe` y `karla@demo.pe`, nutricionista `nutri@demo.pe`, 8 clientes (uno `lucia@demo.pe`) con rutinas, dietas, 4 semanas de entrenamientos, comidas y check-ins realistas; y una organización trainer "Coach Karla" de `karla@demo.pe` con `lucia@demo.pe` también como cliente. Contraseña de todos: `demo1234`.
- IA (`apps/api/src/ai/`): interfaz `FoodClassifier` (Jev) y `Writer` (Luna). Implementaciones reales: Jev vía la API de TypeSafe AI (investiga su API HTTP en https://typesafe.ai — modelo `jev-1.14.0`, primitivas Choice/Box/Score; si no encuentras documentación pública suficiente, implementa la llamada según lo que haya y déjalo detrás de la interfaz) y Luna vía OpenAI (`gpt-6-luna`, SDK oficial `openai`). Sin claves → proveedor `simulado` determinista (por hash de la imagen elige platos del catálogo) como dice la SPEC. Normaliza imágenes con `sharp`.
- Archivos: guardado local en `.data/uploads` detrás de una interfaz `Storage` (para cambiar a S3/R2 después).
- Proceso diario de clientes activos: función que se puede llamar con `pnpm --filter @easygym/api job:active-clients` y que además corre al iniciar y cada 24 h en el proceso.
- Correo: interfaz `Mailer`; con `SMTP_URL` usa nodemailer, si no escribe en el log.
- **Pruebas** (vitest, PGlite en memoria): auth, aislamiento entre organizaciones (un usuario de la org A nunca ve datos de la B, ni cambiando `X-Org-Id`), visibilidad de entrenador vs dueño, invitaciones, rutina→asignar→entrenar→récord, dieta→registrar comida→totales, foto del plato con proveedor simulado (tope diario 429), check-in y revisión, mensajes, conteo de clientes activos por mes.
- `pnpm dev` en la raíz debe levantar la API en `:8787`. Scripts: `dev`, `build`, `start`, `test`, `typecheck`, `db:migrate`, `db:seed`.
- Exporta los tipos del contrato desde `packages/shared/src/api-types.ts` (solo tipos TS, coinciden con docs/API.md) para que el panel los use.

No toques `apps/web`, `apps/mobile` ni `packages/db/seed/data/`.
