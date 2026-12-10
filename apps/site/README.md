# Rutina Club: web de marketing

Sitio estático en Astro para `rutinaclub.com`: 21 páginas para vender a dueños de gimnasio y entrenadores, con la marca Check (`@easygym/brand`, ver `docs/MARCA.md`), SEO, JSON-LD, `llms.txt` y una imagen para compartir por página. Sin precios: el plan se acuerda con cada gym.

## Comandos (desde `apps/site`)

- `pnpm dev`: servidor de desarrollo. No uses el puerto 4321 si hay procesos viejos: `pnpm dev --port 4400`.
- `pnpm build`: genera `dist/` (antes corre `scripts/marca.mjs`, que copia los recursos de la marca).
- `pnpm check:links`: enlaces, anclas, imágenes y fuentes rotas del build (corre en CI, job `site`).
- `pnpm og`: regenera las imágenes para compartir (`public/og`).

En CI, Lighthouse móvil (`lighthouserc.json`) corre 3 veces cada página y toma la mediana: rendimiento ≥ 0,9; accesibilidad, buenas prácticas y SEO ≥ 0,95.

## Capturas del producto

- **Panel** (`src/assets/panel`): `node apps/site/scripts/capturas-panel.mjs` desde la raíz, con la API (8787) y el panel (3000) levantados sobre la semilla demo. Graba cada pantalla entera (`panel-x`, 1440 × 900 a 2x) y su recorte sin la barra lateral (`panel-x-zoom`, 1180 px a 3x), que es el que muestra el marco del navegador. Gym Titan sale con el naranja de fábrica y también pasado a verde por la API; la rutina y la marca, en Coach Karla (rosa). Después, `--webp` las pasa a `src/assets/panel`, y hay que detener la API y volver a sembrar (`pnpm db:seed --demo`).
- **App** (`src/assets/app`): APK `--profile` en el emulador, entrando como lucia@demo.pe.
- **Fotos** (`src/assets/fotos`): con licencia libre, créditos en `CREDITOS.md` y en `/creditos`.

## Capturas de la web

`node scripts/capturas-web.mjs [puerto]` (después de `pnpm build`) levanta `astro preview` y graba cada página a 1440 y 390 de ancho, en claro y oscuro, en `docs/capturas`.

## Publicar en Cloudflare Pages

- Directorio raíz: `apps/site`. Build: `pnpm build`. Salida: `dist`.
- Dominio: `rutinaclub.com` (y `www` con redirección).

## Pendiente

- La app no está en Google Play todavía: la web solo dice "Android".
- Textos legales: revisión de un abogado y datos de la empresa (por eso `terminos` y `privacidad` llevan `noindex`).
