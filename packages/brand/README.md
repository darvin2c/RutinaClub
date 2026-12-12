# @easygym/brand

Marca de la plataforma Rutina Club (identidad «Check»). El manual está en [`docs/MARCA.md`](../../docs/MARCA.md) y el libro visual en `apps/brand/index.html`. Para abrirlo, sirve la raíz del repo por http, por ejemplo con `python -m http.server`, y entra a `/apps/brand/`.

- `src/marca.mjs`: la fuente única (símbolo, colores, contraste, tipografía, radios).
- `src/logotipo.json`: «Rutina Club» en trazos (Bricolage Grotesque 800).
- `svg/`, `png/`: logo horizontal y vertical, símbolo, símbolo chico (16 px) y logotipo, en cinco versiones de color.
- `web/`: favicon.svg, favicon.ico, apple-touch-icon, íconos 192/512, maskable, site.webmanifest, og-base.png.
- `android/res/`: ícono adaptable (frente, fondo y monocromo), PNG heredados, ícono de notificación. `android/play-store-512.png`.
- `fonts/`: Bricolage Grotesque y Figtree en woff2 variable, con sus licencias OFL.
- `tokens/`: `tokens.css` (`--rc-*`), `tokens.ts`, `tokens.json`, `contraste.json`.
- `dart/rutina_club_marca.dart`: los mismos tokens para Flutter.

```sh
pnpm --filter @easygym/brand generar   # rehace svg, png, web, android, tokens y dart (necesita Google Chrome)
python packages/brand/scripts/logotipo.py "<ruta>/BricolageGrotesque[opsz,wdth,wght].ttf"   # rehace el logotipo (fonttools + uharfbuzz)
```

El generador falla si algún par de colores de la tabla de contraste baja de AA.
