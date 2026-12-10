# API de easyGym (`@easygym/api`)

Hono sobre Node + Better Auth (email y contraseña, `bearer` para la app) + Drizzle. Contrato: [`docs/API.md`](../../docs/API.md). Tipos del contrato para el panel: `@easygym/shared/api-types`.

## Arrancar

```sh
pnpm install
pnpm db:seed --demo   # catálogo + Gym Titan y Coach Karla (contraseña de todos: demo1234)
pnpm dev              # API en http://localhost:8787
```

Sin `DATABASE_URL` usa **PGlite** en `.data/pglite` (Postgres embebido, un solo proceso: detén la API antes de correr `db:seed`, `db:migrate` o el proceso de clientes activos; si no, avisa que está en uso). Con `DATABASE_URL` usa Postgres con `postgres-js`. Las migraciones (drizzle-kit, en `packages/db/drizzle`) son las mismas y la API las aplica al iniciar.

Cuentas demo: `dueno@demo.pe`, `diego@demo.pe`, `karla@demo.pe` (entrenadora en el gym y dueña de "Coach Karla"), `nutri@demo.pe`, clientes `lucia@demo.pe` (en las dos organizaciones), `carlos@`, `ana@`, `jorge@`, `milagros@`, `renzo@`, `sofia@`, `piero@demo.pe`.

## Scripts

| | |
|---|---|
| `pnpm --filter @easygym/api dev` | desarrollo con recarga (`pnpm dev` en la raíz hace lo mismo vía turbo) |
| `build` / `start` | empaqueta en `dist/` (con las migraciones) y lo corre con Node |
| `test` | vitest con PGlite en memoria |
| `typecheck` | `tsc --noEmit` |
| `db:migrate` / `db:seed [--demo]` | migraciones y semilla (`@easygym/db`) |
| `job:active-clients` | marca a los clientes activos del mes (también corre al iniciar y cada 24 h) |

## Cómo está armado

- `src/lib/context.ts`: `requireAuth` (cookie o Bearer) y `requireOrg`, que verifica la membresía de `X-Org-Id` en cada pedido y deja `{ user, org, role, clientScope }`.
- `src/lib/access.ts`: clientes visibles (`all` para owner/admin o `staffSeesAllClients`, `assigned` para trainer/nutritionist, `self` para el cliente). Toda consulta filtra por `org_id` de la membresía verificada.
- `src/ai/`: `FoodClassifier` (Jev, TypeSafe System One `jev-1.14.0`: Choice hasta 255 opciones, en dos niveles grupo → plato si hay más, y Box) y `Writer` (Luna, OpenAI `gpt-6-luna`). Sin `TYPESAFE_API_KEY` u `OPENAI_API_KEY` todo va en modo `simulado` determinista. Las kcal y macros siempre salen de la tabla de alimentos. Las fotos se normalizan con `sharp` (EXIF, JPEG, lado mayor ≤ 1568 px).
- `src/storage.ts` (`Storage`, hoy disco en `.data/uploads`), `src/mailer.ts` (`Mailer`: nodemailer con `SMTP_URL`, si no al log).
- Los archivos privados se sirven en `GET /api/files/:key`: la organización sale del archivo (un `<img>` no manda `X-Org-Id`) y se verifica membresía y acceso al cliente.
- Las horas salen en ISO con la zona de la organización y milisegundos (`2026-12-08T13:24:00.123-05:00`), así el `createdAt` de un mensaje sirve tal cual para `?after=`.
