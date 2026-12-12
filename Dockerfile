# Imagen de producción de la API de Rutina Club (y del servicio `migrate`, que carga el catálogo).
# El panel (apps/web) y la web (apps/site) no van aquí: se publican en Cloudflare Pages
# (docs/DESPLIEGUE.md). OpenShip construye un artefacto por servicio con esta misma receta.

FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
# La misma versión que `packageManager` del package.json raíz.
RUN corepack enable && corepack prepare pnpm@12.16.1 --activate
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
# Solo lo de la API y la base. Sin podar las devDependencies: el catálogo (`migrate`) corre con
# tsx, que es devDependency de @easygym/db.
RUN pnpm install --frozen-lockfile --filter @easygym/api... --filter @easygym/db...

FROM deps AS build
COPY . .
RUN pnpm --filter @easygym/api build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
# Archivos subidos (fotos de perfil, logos, fotos de comidas y check-ins): volumen `uploads`.
ENV UPLOADS_DIR=/data/uploads
RUN mkdir -p /data/uploads
WORKDIR /app/apps/api
EXPOSE 8787
CMD ["node", "dist/index.js"]
