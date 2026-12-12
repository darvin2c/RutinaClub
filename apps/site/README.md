# Rutina Club: web de marketing

Sitio estático en Astro para `rutinaclub.com`: 26 páginas para vender la app con IA (ver `docs/PRODUCTO.md`) a entrenadores, nutricionistas, gimnasios y a quien entrena por su cuenta, con la marca Check (`@easygym/brand`, ver `docs/MARCA.md`: letra blanca en negrita sobre el naranja), SEO, JSON-LD, `llms.txt` y una imagen para compartir por página. Sin montos: se cobra por usuario de la app.

## Comandos (desde `apps/site`)

- `pnpm dev`: servidor de desarrollo. No uses el puerto 4321 si hay procesos viejos: `pnpm dev --port 4400`.
- `pnpm build`: genera `dist/` (antes corre `scripts/marca.mjs`, que copia los recursos de la marca).
- `pnpm check:links`: enlaces, anclas, imágenes y fuentes rotas del build (corre en CI, job `site`).
- `pnpm og`: regenera las imágenes para compartir (`public/og`).

En CI, Lighthouse móvil (`lighthouserc.json`) corre 3 veces cada página y toma la mediana: rendimiento ≥ 0,9; accesibilidad, buenas prácticas y SEO ≥ 0,95.

## Capturas del producto

- **App con IA** (`src/assets/ia`): recortes de `docs/app-ia/capturas`, solo la mitad de la **app real** (sin el marco del prototipo): la mitad derecha en `fase2` y `fase3` (646 × 1400) y la izquierda en la fase 1 (415 × 900). Las de Gym Titan van en naranja en todo el sitio. Las de colores propios van **solo** en `/funciones/tu-marca`: `marca-*` (Coach Rosa en azul) y `hoy-oscuro`/`organizaciones` (Lucía con Coach Karla en rosado). Esas ocho salen de `docs/app-ia/capturas/marca` (1080 × 2399, la prueba `marca` de `capturas_test.dart`; ver su README), recortadas al centro a 1080 × 2340, la proporción del marco.
- No hay capturas del panel: el panel quedó solo para reportes y equipo y la web lo cuenta con texto. Tampoco del catálogo de profesionales (abre en la fase 4): la página usa fotos y texto, sin pantallas inventadas.
- **App del cliente** (`src/assets/app`): APK `--profile` en el emulador, entrando como lucia@demo.pe (foto del plato, sesión, progreso).
- **Fotos** (`src/assets/fotos`): con licencia libre, créditos en `CREDITOS.md` y en `/creditos`.

## Capturas de la web

`node scripts/capturas-web.mjs [puerto]` (después de `pnpm build`) levanta `astro preview` y graba cada página a 1440 y 390 de ancho, en claro y oscuro, en `docs/capturas`.

## Publicar en Cloudflare Pages

- Directorio raíz: `apps/site`. Build: `pnpm build`. Salida: `dist`.
- Dominio: `rutinaclub.com` (y `www` con redirección).

## Pendiente

- Cabeceras: `scripts/cabeceras.mjs` corre después del build y escribe `dist/_headers` (Cloudflare Pages) con HSTS y una Content-Security-Policy sin `unsafe-inline` en scripts: los scripts en línea de `Base.astro` entran por su hash, calculado sobre el HTML armado. No escribas `public/_headers` a mano.
- Las cifras del catálogo (ejercicios y alimentos) no se escriben a mano: se cuentan del seed de `@easygym/db` (`packages/db/seed/data`) en cada build. En las páginas usa `CATALOGO` (`src/lib/site.ts`); en las guías, `{{ejercicios}}` y `{{alimentos}}` (`scripts/catalogo.mjs`). `check.mjs` falla si alguna página dice otra cifra.
- La app no está en Google Play todavía: las acciones llevan a `/contacto` para pedir el enlace. Cuando esté, pon el enlace en `PLAY` (`src/lib/site.ts`) y todas las acciones pasan a «Descarga la app».
- El catálogo de profesionales dice «abre pronto»: cámbialo cuando esté en la app.
- Textos legales: revisión de un abogado y datos de la empresa (por eso `terminos` y `privacidad` llevan `noindex`).
