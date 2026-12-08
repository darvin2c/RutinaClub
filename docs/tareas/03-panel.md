# Tarea 03 — Panel web de la organización (`apps/web`)

Panel para `owner`, `admin`, `trainer`, `nutritionist`, contra `docs/API.md`. **Aspecto = estándar de sallca** (`docs/DESIGN.md`; lee los archivos de sallca que se indican ahí con `gh api`). Prototipo de referencia en `docs/prototipo/Main.dc.html`.

- Stack: TanStack Start (o TanStack Router + Vite SPA si Start complica; el panel no necesita SSR), TanStack Query, TanStack Form + zod, Tailwind 4, shadcn/ui (`base-nova`, neutral, lucide), Manrope. Cliente de auth `better-auth/react` contra `VITE_API_URL` (por defecto `http://localhost:8787`) con cookies. Tipos desde `@easygym/shared` (`api-types.ts`, lo crea la tarea 01; si aún no existe, crea tus tipos locales iguales a docs/API.md en `src/lib/api-types.ts` y luego cámbialos).
- Pantallas:
  - Entrar, crear cuenta, olvidé contraseña (si Better Auth lo da), **aceptar invitación** (`/invitacion/:id`, con la marca de la organización).
  - Crear organización (gym o entrenador) si no tiene ninguna; **selector de organización** en el sidebar.
  - **Inicio**: KPIs, "Necesitan atención" con acción, plan y uso (conteo de clientes activos por mes, "Precio según tu plan").
  - **Clientes**: tabla con búsqueda y filtros (Todos/Activos/Por vencer/Inactivos), invitar cliente, **ficha del cliente** con pestañas: Resumen (datos, estado activo/inactivo con fecha de fin, entrenador y nutricionista asignados), Rutina (asignar plantilla, editar la suya), Dieta (igual), Entrenamientos (historial con series), Comidas (por día, con foto si vino de foto), Progreso (gráfico de peso y medidas, fotos, récords), Check-ins (revisar y comentar), Mensajes (hilo, refresco cada 15 s).
  - **Rutinas**: plantillas, editor con días y ejercicios (buscar en la biblioteca, series, reps min-max, descanso, peso, nota; reordenar).
  - **Ejercicios**: biblioteca con filtros, crear/editar los propios.
  - **Dietas**: plantillas, editor (meta kcal y macros, comidas con hora, intercambios por grupo, menú de ejemplo; ayuda que suma kcal de los intercambios).
  - **Alimentos**: buscar en la tabla INS, crear propios.
  - **Mensajes**: bandeja de hilos con no leídos.
  - **Equipo**: miembros, roles, invitar, quitar; invitaciones pendientes (copiar enlace).
  - **Marca**: nombre, logo, 12 colores sugeridos de sallca + libre, avisos (casi blanco, rojizo), "Así queda", fondo de la app claro/oscuro, **vista previa del teléfono** (HTML que imita la pantalla Hoy de la app con la paleta) — como el prototipo.
  - **Ajustes**: zona horaria, `staffSeesAllClients`, tope de fotos por día.
- Menú según rol (permisos de docs/API.md). Estados vacíos, de carga y de error en todo. Responsive (sidebar se vuelve hoja en móvil).
- La paleta de la organización activa se aplica en `:root` con `brandPalette` de `@easygym/shared`.
- Pruebas: vitest + Testing Library para formularios y lógica; **Playwright** e2e contra la API real con el seed demo (`dueno@demo.pe` / `demo1234`): entrar, cambiar color de marca, invitar cliente, asignar rutina, revisar check-in. Mientras la API no esté lista, avanza con la UI contra el contrato (puedes usar MSW solo en desarrollo/pruebas); el supervisor te avisará cuando la API esté en la rama base para que integres y corras el e2e.
- `pnpm dev` levanta el panel en `:3000`.

No toques `apps/api`, `packages/db` ni `apps/mobile`.
