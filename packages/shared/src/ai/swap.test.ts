// Calidad de los reemplazos con el catálogo real. Con REEMPLAZOS_MD=<ruta> además escribe la tabla de revisión
// (docs/REEMPLAZOS.md): los 30 ejercicios que más salen en rutinas generadas y su reemplazo en 4 casos reales.
import { readFileSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { ExerciseSafety, Goal, Joint } from "../api-ia-types"
import { INJURY_LOAD_MIN } from "./clinical"
import { SimulatedDecider } from "./decider"
import { type CatalogExercise, generateRoutine, type RoutineContext } from "./routine"
import { COMPATIBLE, replacementCandidates, type SwapSource, samePattern } from "./swap"

const data = (f: string) => JSON.parse(readFileSync(new URL(`../../../db/seed/data/${f}`, import.meta.url), "utf8"))
const exSafety = data("exercise-safety.json") as Record<string, ExerciseSafety>
const catalog: CatalogExercise[] = (
  data("exercises.json") as { key: string; name: string; primaryMuscle: string; equipment: string; level: string }[]
).map((e) => ({
  id: e.key,
  key: e.key,
  name: e.name,
  primaryMuscle: e.primaryMuscle,
  equipment: e.equipment,
  level: e.level as CatalogExercise["level"],
  safety: exSafety[e.key] ?? null,
}))
const byId = new Map(catalog.map((e) => [e.id, e]))
const ALL = ["barra", "mancuernas", "maquina", "polea", "kettlebell", "banda", "banco", "otro"]

const base: RoutineContext = {
  actor: "profesional",
  goal: "ganar_musculo",
  level: "intermedio",
  daysPerWeek: 4,
  sessionMinutes: 60,
  equipment: { places: ["gym"], items: [] },
  injuredJoints: [],
  parq: null,
  pregnant: false,
  bmi: 24,
  newToTraining: false,
  likes: [],
  dislikes: [],
  weekdays: [],
  request: "",
  recentBestKg: {},
}

const src = (ex: CatalogExercise): SwapSource => ({
  exerciseId: ex.id,
  exercise: {
    name: ex.name,
    primaryMuscle: ex.primaryMuscle,
    equipment: ex.equipment,
    level: ex.level,
    pattern: ex.safety?.pattern ?? "",
  },
  durationS: ex.safety?.timed ? 30 : null,
})

type Case = {
  key: string
  label: string
  ctx: RoutineContext
  prefer: string[]
  /** Qué filas hay que cambiar en este caso. */
  needs: (ex: CatalogExercise) => boolean
}
const cases: Case[] = [
  {
    key: "casa_mancuernas",
    label: "En casa, solo mancuernas",
    ctx: { ...base, equipment: { places: ["casa"], items: ["mancuernas"] } },
    prefer: ["mancuernas"],
    needs: (ex) => !["mancuernas", "peso_corporal"].includes(ex.equipment),
  },
  {
    key: "sin_barra",
    label: "Sin barra",
    ctx: { ...base, equipment: { places: ["casa"], items: ALL.filter((x) => x !== "barra") } },
    prefer: [],
    needs: (ex) => ex.equipment === "barra",
  },
  {
    key: "dolor_hombro",
    label: "Dolor de hombro",
    ctx: { ...base, injuredJoints: ["hombro" as Joint] },
    prefer: [],
    needs: (ex) => (ex.safety?.jointLoad.hombro ?? 0) >= INJURY_LOAD_MIN,
  },
  {
    key: "peso_corporal",
    label: "Solo peso corporal",
    ctx: { ...base, equipment: { places: ["casa"], items: [] } },
    prefer: ["peso_corporal"],
    needs: (ex) => ex.equipment !== "peso_corporal",
  },
]

async function commonExercises(n: number): Promise<{ ex: CatalogExercise; count: number }[]> {
  const counts = new Map<string, number>()
  const goals: Goal[] = ["ganar_musculo", "bajar_grasa", "energia", "mantener"]
  const levels = ["principiante", "intermedio"] as const
  let id = 0
  for (const goal of goals)
    for (const level of levels)
      for (const days of [2, 3, 4, 5]) {
        const ctx = { ...base, goal, level, daysPerWeek: days, newToTraining: level === "principiante" }
        const r = await generateRoutine(catalog, ctx, new SimulatedDecider(), () => `x${++id}`)
        for (const d of r.draft.days)
          for (const row of d.rows) counts.set(row.exerciseId, (counts.get(row.exerciseId) ?? 0) + 1)
      }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, count]) => ({ ex: byId.get(k) as CatalogExercise, count }))
}

describe("reemplazos", () => {
  it("nunca cambian de músculo principal; el patrón es el mismo o uno compatible, y el mismo va primero", () => {
    for (const c of cases)
      for (const ex of catalog.filter((e) => e.safety && c.needs(e))) {
        const alts = replacementCandidates(src(ex), catalog, c.ctx, { prefer: c.prefer })
        for (const alt of alts) {
          expect(alt.primaryMuscle, `${ex.name} → ${alt.name}`).toBe(ex.primaryMuscle)
          const p = alt.safety?.pattern as string
          expect(
            p === ex.safety?.pattern || (COMPATIBLE[ex.safety?.pattern as string] ?? []).includes(p),
            `${ex.name} → ${alt.name}`,
          ).toBe(true)
        }
        const firstClose = alts.findIndex((a) => !samePattern(src(ex), a))
        if (firstClose >= 0) expect(alts.slice(firstClose).every((a) => !samePattern(src(ex), a))).toBe(true)
      }
  })

  it("los casos que vio la app con el pedido de Sofía", () => {
    const home = cases[0] as Case
    const first = (key: string) =>
      replacementCandidates(src(byId.get(key) as CatalogExercise), catalog, home.ctx, { prefer: home.prefer })[0]?.name
    // Extensión de cuádriceps: con mancuernas no hay del mismo patrón; va un cuádriceps parecido (nunca una
    // abducción de cadera), y se marca como parecido.
    const ext = byId.get("extension-de-cuadriceps") as CatalogExercise
    const alt = replacementCandidates(src(ext), catalog, home.ctx, { prefer: home.prefer })[0]
    expect(alt?.primaryMuscle).toBe("cuadriceps")
    expect(alt && samePattern(src(ext), alt)).toBe(false)
    // Con banda sí hay una extensión de cuádriceps.
    const band = { ...home.ctx, equipment: { places: ["casa"], items: ["banda"] } }
    expect(replacementCandidates(src(ext), catalog, band, { prefer: ["banda"] })[0]?.name).toBe(
      "Extensión de cuádriceps con banda",
    )
    // Las dominadas necesitan barra fija: en casa sin ella no se proponen.
    for (const c of cases.filter(
      (x) => x.ctx.equipment.places.includes("casa") && !x.ctx.equipment.items.includes("otro"),
    ))
      for (const ex of catalog.filter((e) => e.safety?.pattern === "jalon_v"))
        for (const a of replacementCandidates(src(ex), catalog, c.ctx, { prefer: c.prefer }))
          expect(a.name, c.label).not.toMatch(/^Dominadas(?! asistidas)/)
    // Fondos en máquina (tríceps) no pasa a aperturas (pecho).
    expect(first("fondos-maquina")).toBe("Flexiones diamante")
    // Con mancuernas, la sentadilla va con mancuerna antes que libre.
    expect(first("sentadilla-con-barra")).toMatch(/mancuerna/i)
    expect(first("prensa-de-piernas")).toMatch(/mancuerna/i)
  })

  it.skipIf(!process.env.REEMPLAZOS_MD)("escribe la tabla de revisión", async () => {
    const top = await commonExercises(30)
    const cell = (c: Case, ex: CatalogExercise) => {
      if (!c.needs(ex)) return "—"
      const alts = replacementCandidates(src(ex), catalog, c.ctx, { prefer: c.prefer })
      if (!alts.length) return "**quitar** (no hay del mismo músculo)"
      const name = (a: CatalogExercise) => {
        const close = samePattern(src(ex), a) ? "" : " _(parecido)_"
        const joint = c.ctx.injuredJoints[0]
        const warn = joint && (a.safety?.jointLoad[joint] ?? 0) >= 1 ? " ⚠ revisa" : ""
        return `${a.name}${close}${warn}`
      }
      const [a, b] = alts
      return `${name(a as CatalogExercise)}${b ? ` · luego ${name(b)}` : ""}`
    }
    const lines = [
      "# Reemplazos de ejercicios: tabla de revisión",
      "",
      "Generada con `REEMPLAZOS_MD=../../docs/REEMPLAZOS.md pnpm --filter @easygym/shared test swap` a partir del catálogo",
      "real y la regla de `packages/shared/src/ai/swap.ts`:",
      "",
      "- **Regla dura:** el reemplazo trabaja el mismo músculo principal y le sirve al cliente (equipo, nivel, lesiones,",
      "  impacto). Primero, el mismo patrón de movimiento. Si no hay, un patrón compatible del mismo músculo, marcado",
      "  _(parecido)_ y dicho en el porqué («parecido, no igual»). Quitar es el último recurso.",
      "- **Dolor:** ⚠ revisa = el reemplazo todavía usa esa articulación (poca carga). Queda, con el aviso `PAIN_REVIEW`",
      "  al profesional; un pedido por dolor nunca se aprueba solo.",
      "- **Orden:** primero el equipo que el cliente dijo tener, luego sin equipo, luego la misma familia («Sentadilla …»)",
      "  y el nivel más parecido. En los pedidos del cliente, Jev elige entre los 5 primeros con el texto del pedido.",
      "",
      "Filas: los 30 ejercicios que más salen en 32 rutinas generadas (4 objetivos × 2 niveles × 2 a 5 días, en gimnasio).",
      "«—»: en ese caso el ejercicio no se cambia. Se muestra el primer reemplazo y el siguiente.",
      "",
      `| # | Ejercicio | Músculo · patrón | Veces | ${cases.map((c) => c.label).join(" | ")} |`,
      `|---|---|---|---|${cases.map(() => "---").join("|")}|`,
      ...top.map(
        ({ ex, count }, i) =>
          `| ${i + 1} | ${ex.name} | ${ex.primaryMuscle} · ${ex.safety?.pattern} | ${count} | ${cases.map((c) => cell(c, ex)).join(" | ")} |`,
      ),
      "",
      "## Decisiones de la revisión",
      "",
      "- **Dominadas** y ejercicios colgados: equipo «otro» (barra fija), no peso corporal; en casa sin ella no se proponen.",
      "- **Dolor de hombro:** los empujes con banda quedan, con aviso «Revisa: dolor de hombro» al profesional.",
      "- **Catálogo nuevo:** sentadilla goblet con mancuerna, sentadilla con mancuernas, sentadilla búlgara con",
      "  mancuernas, sissy squat, extensión de cuádriceps con banda, extensión lumbar en el piso y pullover en el piso",
      "  con mancuerna (las elevaciones laterales con banda ya estaban).",
      "",
    ]
    writeFileSync(process.env.REEMPLAZOS_MD as string, lines.join("\n"))
  })
})
