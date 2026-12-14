# Rutina Club · sistema de diseño del sitio

Tema Hallmark **Ultraviolet**, recoloreado al naranja de la marca. Todo vive en `src/styles/rc.css`; una página
solo agrega su propia hoja si tiene una pieza única (como `inicio.css`).

## Reglas
- Papel grafito frío (`--color-paper`, `-2`, `-3`) y tinta azul grafito. Modo claro y oscuro (`html[data-scheme]`).
- Naranja (`--color-accent`) con letra oscura encima. Una sola píldora rellena (`.rc-btn--primario`) por pantalla;
  la otra acción va en contorno (`.rc-btn--secundario`). Cifras grandes en Outfit 300 (`.rc-figures`).
- Títulos en Outfit 500, minúsculas, tracking −0.035em. Texto en Onest. Etiquetas (`.rc-label`) en minúsculas, nunca
  versalitas ni "eyebrows" sobre los títulos.
- Superficies sin borde, radio 16 px; capturas reales sin marco de teléfono (`Phone`, `Browser` → `.rc-shot`).
- Bandas: `rc-section` (papel), `rc-section--2` (papel 2), `rc-section--tinta` (oscura), `rc-section--campo`
  (naranja; máximo una por página además del cierre).
- Rejilla de 12: `.rc-container` + `.rc-grid` + `.c-<inicio>-<fin>` (1-4, 1-5, 1-6, 1-7, 1-8, 5-12, 6-12, 7-12,
  8-12, 9-12). Bajo 60rem todo se apila.
- Piezas: `.rc-head(--split)`, `.rc-lead`, `.rc-muted`, `.rc-rows`, `.rc-cards`/`.rc-card`, `.rc-shots`
  (`--n`), `.rc-caption`, `.rc-checks`, `.rc-table`, `.rc-form`/`.rc-field`, `.rc-faq`, `.rc-prose`, `.rc-well`,
  `.rc-pill`, `.rc-link`, `.rc-foto`.
- Movimiento (Emil Kowalski): ease-out `cubic-bezier(0.23,1,0.32,1)`, menos de 300 ms en la interfaz, solo
  transform y opacity, `scale(0.97)` al presionar, hover solo con `(hover:hover) and (pointer:fine)`.
- Sin puntos medios en textos, sin flechas en enlaces, sin cifras inventadas.
