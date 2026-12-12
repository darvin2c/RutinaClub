# Rutina Club

SaaS para gyms y entrenadores: rutinas, dietas y seguimiento de clientes. Web: [rutinaclub.com](https://rutinaclub.com); panel: [app.rutinaclub.com](https://app.rutinaclub.com).

El código conserva el nombre interno `easygym` (paquetes `@easygym/*`, base de datos, claves de `localStorage`); la marca visible es Rutina Club.

- `apps/api` — API (Hono + Better Auth + Drizzle + Postgres/PGlite)
- `apps/web` — panel de la organización (TanStack Start, estándar visual de sallca)
- `apps/mobile` — app del cliente (Flutter, Android primero)
- `packages/shared` — código compartido (paleta de marca de sallca)
- `docs/` — `SPEC.md` (qué hace), `API.md` (contrato), `DESIGN.md` (cómo se ve), `DESPLIEGUE.md` (producción)
