# Design: Rutina Club (rutinaclub.com)

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

## System
- Genre: atmospheric
- Shape of the first page: Conversational FAQ (hero: Counter)
- Theme: Ribbon (deal 1/3, seed app-personal-trainers-nutritionists-a671·a1929101·2026-12-15·r0), brand kept: palette and faces from `packages/brand/src/marca.mjs`
- Axes: light/grotesk-sans/chromatic-orange · posture: restrained · modes: light (dawn) + dark (two-in-the-morning), `html[data-scheme]`

## Tokens
`src/styles/tokens.css` is the source of truth. The roles:
```css
:root {
  --color-paper: oklch(96.7% 0.003 265);  --color-paper-2: oklch(99.2% 0.002 265);  --color-paper-3: oklch(94.8% 0.005 258);
  --color-ink: oklch(24.3% 0.012 264);  --color-ink-2: oklch(34% 0.016 264);  --color-muted: oklch(49.2% 0.022 266);  --color-rule: oklch(89.7% 0.009 265);
  --color-accent: oklch(68.2% 0.211 38);  --color-accent-ink: oklch(99.4% 0.002 265);  --color-accent-text: oklch(55.3% 0.174 38);  --color-focus: oklch(24.3% 0.012 264);
  --color-band: oklch(20.5% 0.010 268);  --color-band-ink: oklch(96.4% 0.003 265);
  --font-display: "Bricolage Grotesque Variable" (500);  --font-body: "Figtree Variable" (400, 350 in dark);
  --radius-card: 20px;  --radius-part: 8px;  --radius-shot: 22px (30px on a phone capture);  --radius-pill: 999px;  --rule-hair: 1px;  --shadow-card: none;
}
```
The spacing scale, the type scale, the easings (Emil Kowalski's: ease-out 0.23,1,0.32,1; ease-in-out 0.77,0,0.175,1; drawer 0.32,0.72,0,1) and the durations live in `tokens.css`. Page CSS uses tokens only.

## Material (Ribbon)
- Machined parts lit from above: pills and panels in a top-to-bottom metal gradient with `--edge-light` and `--shadow-part` / `--shadow-panel` (no shadows in dark: elevation by lightness).
- Rules, not boxes, in reading sections: `.rows`, `.levels` (name in the display face, its line, the level as a light display figure).
- The product is the real capture (`Phone`, `Browser` components → `.shot`), never a drawn device, never a built mock.
- `.band` is the night: graphite ground with its own ink; once or twice a page (the footer is one).

## Controls
- Primary: the brand orange, white label at 19px weight 700 (large text; owner's rule), pill, 52px; one per screen.
- Secondary: machined metal pill, same radius and height. Links: `.link`, underline that warms to the accent on hover.

## Motion
- Character: calm. Press: 1px down at 160ms. Menus scale from the trigger (0.95 + opacity, 200ms ease-out). No reveal on scroll; under reduced motion everything ends at once.

## Pages (shape · hero posture)
- `/` Conversational FAQ · Counter
- `/funciones` Index-First · Banner
- `/funciones/crear-con-ia` Narrative Workflow · Stage
- `/funciones/ajustes`, `/funciones/app-del-cliente` Feature Stack · Stage
- `/funciones/mensajes`, `/funciones/nutricion` Split Studio · Stage
- `/funciones/tu-marca` Catalogue · Stage
- `/funciones/panel` Workbench · Stage
- `/como-funciona-la-ia` Manifesto · Corridor
- `/entrenadores`, `/gimnasios`, `/entrena-por-tu-cuenta` Split Studio · Stage (vary the ratios and the side)
- `/profesionales` Photographic · Stage
- `/planes` Offer and Table · Banner
- `/contacto` Counter (the email and the three paths) · Counter
- `/preguntas` Conversational FAQ · Banner
- `/guias` Index-First · Banner · `/guias/[slug]`, legal pages Long Document · Banner
- `/404` Corridor

## Exports
`src/styles/tokens.css` in this project.
