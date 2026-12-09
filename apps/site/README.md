# Rutina Club: web de marketing

Sitio estático (HTML, CSS y un poco de JS) para `rutinaclub.com`. No tiene build ni dependencias.

## Archivos

- `index.html`: la página principal (hero, cómo funciona, panel, app, foto del plato, marca, "Empieza", preguntas).
- `terminos.html`, `privacidad.html`: páginas legales **en borrador** (faltan razón social, RUC y ley aplicable, marcados en el texto).
- `style.css` (página), `legal.css` (páginas legales), `tokens.css` (colores, tipos y escala; claro y oscuro), `base.css` (base de Hallmark).
- `site.js`: modo claro/oscuro (recuerda la elección en `localStorage`), pestañas del panel y la foto del plato fija al costado. Sin JS la página se ve completa.
- `img/`: capturas reales del producto, todas del 9 de diciembre de 2026 con la semilla demo (`pnpm db:seed --demo`). Panel: `node apps/site/scripts/capturas-panel.mjs` con la API (8787) y el panel (3000) levantados. App: APK `--profile` en el emulador, entrando como lucia@demo.pe; las pantallas con barra inferior se recortan por encima de la barra para que nada asome debajo.
- `scripts/check.mjs`: revisa enlaces, anclas, imágenes y fuentes rotas (corre en CI, job `site`).
- `fonts/`: Saira Condensed 800 y Albert Sans (Google Fonts, licencia SIL Open Font License 1.1), autoalojadas.
- `docs/`: capturas de la web a 1440 y 390 px, en claro y oscuro.
- `.hallmark/`: registro del skill Hallmark con el que se diseñó (tema Sport, marca, pre-vuelo).

## Ver en local

```sh
cd apps/site
python -m http.server 4173   # o: npx serve .
```

Abre http://localhost:4173. Con `file://` el navegador bloquea las fuentes; usa un servidor.

## Publicar en Cloudflare Pages

- Proyecto conectado al repo, rama de producción la que corresponda.
- **Directorio raíz:** `apps/site`
- **Comando de build:** ninguno (vacío)
- **Directorio de salida:** `.` (la raíz `apps/site`)
- Dominio personalizado: `rutinaclub.com` (y `www` con redirección).

## Créditos

- Foto del plato que aparece en las capturas de la app: [Lomo Saltado](https://commons.wikimedia.org/wiki/File:Lomo_Saltado.JPG), de HugoMon, CC BY 3.0 (crédito en el pie de la web).

## Enlaces

- "Crear mi cuenta" → https://app.rutinaclub.com/crear-cuenta
- "Entrar" → https://app.rutinaclub.com
- "Hablemos" y contacto → mailto:hola@rutinaclub.com

## Pendiente

- La app no está en Google Play todavía: la web solo dice "Android". Cuando esté publicada, agregar el botón de la tienda.
- Precio: no se muestra a propósito; el plan se acuerda con cada gym.
- Textos legales: revisión de un abogado y datos de la empresa.

## Revisión de diseño

`node <skill hallmark>/scripts/sloplint.mjs index.html terminos.html privacidad.html style.css legal.css --genre editorial --url http://localhost:4173/` → 0 FAIL.
