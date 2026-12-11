// Cola de render por lotes de las demostraciones 3D (tarea 07): recorre el catálogo, renderiza cada ejercicio con
// render.ts (un proceso por ejercicio, un solo Blender a la vez, con la guarda de memoria) y se puede cortar y
// retomar en cualquier momento sin perder trabajo:
//   - un ejercicio con front.mp4 y side.mp4 en salida-3d/<clave>/ ya está hecho y se salta;
//   - un clip a medias retoma desde el último cuadro escrito (render.ts guarda una firma y reanuda);
//   - si ya se exportó la animación (anim.glb), no se vuelve a abrir el navegador.
// El estado queda en salida-3d/cola.json (hecho, fallido, tiempo de reloj por clip) y al final se extrapola lo que
// falta. Para parar con limpieza entre un ejercicio y el siguiente: crear el archivo salida-3d/PARAR.
//
// Uso:
//   node packages/db/seed/3d/cola.ts                      # todo lo que falta, en el orden del catálogo
//   node packages/db/seed/3d/cola.ts --limit 10           # a lo sumo 10 ejercicios en esta corrida
//   node packages/db/seed/3d/cola.ts --only a,b           # solo esos
//   node packages/db/seed/3d/cola.ts --retry              # reintenta también los que fallaron
//   node packages/db/seed/3d/cola.ts --status             # solo muestra el estado
// Variables: las de render.ts (EASYGYM_BLENDER, EASYGYM_3D_WORK, EASYGYM_3D_OUT).

import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { SOURCES } from "./mapping.ts"
import { here, seedDir } from "./tenset.ts"

type Exercise = { key: string; name: string }
type Entry = { status: "hecho" | "fallido"; wallS: number; at: string; error?: string; tries: number }

const WORK = resolve(process.env.EASYGYM_3D_WORK ?? "C:/src/3dsrc/work")
const OUT = resolve(process.env.EASYGYM_3D_OUT ?? resolve(seedDir, "../../../salida-3d"))
const STATE = resolve(OUT, "cola.json")
const STOP = resolve(OUT, "PARAR")

const args = process.argv.slice(2)
const arg = (name: string) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? "") : null)
const only = arg("--only") ? new Set((arg("--only") ?? "").split(",")) : null
const limit = Number(arg("--limit") ?? Infinity)
const retry = args.includes("--retry")
const statusOnly = args.includes("--status")

mkdirSync(OUT, { recursive: true })
const state: Record<string, Entry> = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {}
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 1))

const exercises: Exercise[] = JSON.parse(readFileSync(resolve(seedDir, "data/exercises.json"), "utf8"))
const done = (key: string) => ["front.mp4", "side.mp4"].every((f) => existsSync(resolve(OUT, key, f)))
/** movimiento disponible: tenset siempre; uno propio solo si ya está escrito en custom/ */
const hasMotion = (key: string) => {
  const s = SOURCES[key]
  if (!s) return false
  return "tenset" in s || existsSync(resolve(here, "custom", `${s.custom}.ts`))
}

const all = exercises.filter((e) => !only || only.has(e.key))
const noMotion = all.filter((e) => !hasMotion(e.key))
const todo = all.filter((e) => hasMotion(e.key) && !done(e.key) && (retry || state[e.key]?.status !== "fallido"))

function report() {
  const ok = Object.values(state).filter((s) => s.status === "hecho" && s.wallS > 0)
  const avg = ok.length ? ok.reduce((a, s) => a + s.wallS, 0) / ok.length : 0
  const left = all.filter((e) => hasMotion(e.key) && !done(e.key)).length
  console.log(
    [
      `hechos ${all.filter((e) => done(e.key)).length} de ${all.length}`,
      `fallidos ${Object.values(state).filter((s) => s.status === "fallido").length}`,
      `sin movimiento ${noMotion.length}`,
      `pendientes ${left}`,
      avg
        ? `promedio ${(avg / 60).toFixed(1)} min de reloj por ejercicio → faltan ≈${((avg * left) / 3600).toFixed(1)} h`
        : "",
    ]
      .filter(Boolean)
      .join(" · "),
  )
  for (const [k, s] of Object.entries(state)) if (s.status === "fallido") console.log(`  fallido ${k}: ${s.error}`)
}

if (statusOnly) {
  report()
  process.exit(0)
}

let n = 0
for (const e of todo) {
  if (n >= limit) break
  if (existsSync(STOP)) {
    console.log("PARAR encontrado: la cola se detiene aquí (borra salida-3d/PARAR para seguir)")
    break
  }
  n++
  const exported = existsSync(resolve(WORK, e.key, "anim.glb")) && existsSync(resolve(WORK, e.key, "export.json"))
  console.log(`\n=== ${n}/${Math.min(todo.length, limit)} ${e.key}${exported ? " (animación ya exportada)" : ""}`)
  const t0 = Date.now()
  try {
    execFileSync(
      process.execPath,
      [resolve(here, "render.ts"), "--only", e.key, ...(exported ? ["--skip-export"] : [])],
      {
        stdio: "inherit",
      },
    )
    if (!done(e.key)) throw new Error("render.ts terminó sin front.mp4 y side.mp4")
    state[e.key] = {
      status: "hecho",
      wallS: (Date.now() - t0) / 1000,
      at: new Date().toISOString(),
      tries: (state[e.key]?.tries ?? 0) + 1,
    }
  } catch (err) {
    const msg =
      String((err as Error).message ?? err)
        .split("\n")[0]
        ?.slice(0, 300) ?? ""
    state[e.key] = {
      status: "fallido",
      wallS: 0,
      at: new Date().toISOString(),
      error: msg,
      tries: (state[e.key]?.tries ?? 0) + 1,
    }
    // la guarda corta Blender por memoria con código 99: no es culpa del ejercicio, se para la cola
    if (/status 99\b/.test(msg)) {
      delete state[e.key]
      save()
      console.log("Blender cortado por falta de memoria: la cola se detiene (se retoma donde quedó)")
      break
    }
  }
  save()
}
report()
