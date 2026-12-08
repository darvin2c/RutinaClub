// Hoja de contacto para revisar a ojo cada animación: por ejercicio, 3 cuadros desde la vista principal
// (la que abre la app) y los mismos 3 de perfil, donde se juzga la técnica.

import { demoMuscles, type Source } from "./mapping.ts"

export type SheetRow = {
  e: { key: string; name: string; primaryMuscle: string; secondaryMuscles: string[] }
  src: Source
  meta?: { durationS: number; bytes: number; props: number; source: string }
  us: number[]
  hero: string[]
  side: string[]
  /** MP4 girando la cámara (ruta absoluta), si se generó */
  video?: string
}

const MUSCLE_ES: Record<string, string> = {
  pecho: "Pecho",
  espalda: "Espalda",
  hombros: "Hombros",
  biceps: "Bíceps",
  triceps: "Tríceps",
  antebrazos: "Antebrazos",
  abdomen: "Abdomen",
  gluteos: "Glúteos",
  cuadriceps: "Cuádriceps",
  isquiotibiales: "Isquiotibiales",
  pantorrillas: "Pantorrillas",
  aductores: "Aductores",
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string)

const PHASE = ["Inicio", "Mitad del recorrido", "Extremo del recorrido"]

export function contactSheet(rows: SheetRow[]): string {
  const date = new Date().toLocaleDateString("es-PE", { day: "numeric", month: "long", year: "numeric" })
  const cards = rows
    .map(({ e, src, meta, us, hero, side, video }) => {
      const muscles = demoMuscles(e)
      const chips = muscles
        .map((m, i) => `<span class="chip ${i === 0 ? "p" : "s"}">${esc(MUSCLE_ES[m] ?? m)}</span>`)
        .join("")
      const origin =
        "tenset" in src
          ? `tenset n.º ${src.tenset} (CC BY 4.0)`
          : `movimiento propio de easyGym (custom/${esc(src.custom)})`
      const t = (u: number) => (meta ? `${(u * meta.durationS).toFixed(1)} s` : `${Math.round(u * 100)} %`)
      const strip = (shots: string[], label: string) =>
        `<div class="strip"><div class="lab">${label}</div>${shots
          .map(
            (s, k) => `<figure><img src="${s}" alt=""><figcaption>${PHASE[k]} · ${t(us[k] ?? 0)}</figcaption></figure>`,
          )
          .join("")}</div>`
      return `<section>
  <header>
    <div>
      <h2>${esc(e.name)}</h2>
      <code>${esc(e.key)}</code>
    </div>
    <div class="chips">${chips}</div>
  </header>
  ${strip(hero, "Vista de la app")}
  ${strip(side, "Perfil (técnica) · otra marca")}
  ${video ? `<p class="vid"><video src="video/${esc(e.key)}.mp4" controls loop muted playsinline></video></p>` : ""}
  <p class="foot">Origen: ${origin}${src.note ? ` · ${esc(src.note)}` : ""}${
    meta
      ? ` · bucle de ${meta.durationS.toFixed(1)} s · ${(meta.bytes / 1024).toFixed(0)} KB · ${meta.props} piezas de equipo`
      : ""
  }</p>
</section>`
    })
    .join("\n")
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>easyGym · revisión 3D</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 40px 48px 56px; background: #f3f4f6; color: #16181d; font: 15px/1.45 "Segoe UI", system-ui, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 26px; letter-spacing: -0.01em; }
  .sub { margin: 0 0 28px; color: #5b6170; }
  .legend { display: inline-flex; gap: 14px; margin-left: 10px; }
  .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -1px; margin-right: 5px; }
  section { background: #fff; border-radius: 14px; padding: 22px 24px 16px; margin-bottom: 24px; box-shadow: 0 1px 2px rgba(0,0,0,.06); }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-bottom: 14px; }
  h2 { margin: 0; font-size: 20px; }
  code { color: #7a8090; font-size: 12.5px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
  .chip { padding: 3px 10px; border-radius: 99px; font-size: 13px; font-weight: 600; }
  .chip.p { background: #2563eb; color: #fff; }
  .chip.s { background: #dbe6fd; color: #1e40af; }
  .strip { display: grid; grid-template-columns: 92px repeat(3, 1fr); gap: 12px; align-items: center; margin-bottom: 10px; }
  .lab { font-size: 12.5px; font-weight: 600; color: #5b6170; text-transform: uppercase; letter-spacing: .04em; }
  figure { margin: 0; }
  img { display: block; width: 100%; aspect-ratio: 1; border-radius: 10px; border: 1px solid #e6e8ec; }
  figcaption { margin-top: 5px; font-size: 12.5px; color: #5b6170; text-align: center; }
  .vid { margin: 8px 0 0 104px; }
  .vid video { width: 320px; border-radius: 10px; border: 1px solid #e6e8ec; }
  .foot { margin: 6px 0 0; font-size: 12.5px; color: #7a8090; }
</style></head>
<body>
<h1>Demostraciones 3D · revisión</h1>
<p class="sub">${rows.length} ejercicio${rows.length === 1 ? "" : "s"} · ${date} · Cuadros sacados del GLB final, tal como lo carga la app.
<span class="legend"><span><i style="background:#2563eb"></i>Músculo principal</span><span><i style="background:#93b1f5"></i>Secundarios</span><span>Color de la marca: easyGym por defecto en la vista de la app; otra marca en el perfil</span></span></p>
${cards}
</body></html>`
}
