// Calidad de los reemplazos con el catálogo real. Con REEMPLAZOS_MD=<ruta> además escribe la tabla de revisión
// (docs/REEMPLAZOS.md): los 30 ejercicios que más salen en rutinas generadas y su reemplazo en 4 casos reales.
import { readFileSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { ExerciseSafety, Goal, Joint } from "../api-ia-types"
import { INJURY_LOAD_MIN } from "./clinical"
import { SimulatedDecider } from "./decider"
import { type CatalogExercise, generateRoutine, type RoutineContext } from "./routine"
import { replacementCandidates, type SwapSource } from "./swap"

const data = (f: string) => JSON.parse(readFileSync(new URL(`../../../db/seed/data/${f}`, import.meta.url), "utf8"))
const exSafety = data("exercise-safety.json") as Record<string, ExerciseSafety>
const catalog: CatalogExercise[] = (
  data("exercises.json") as { key: string; name: string; primaryMuscle: string; equipment: string; level: string }[]
).map((e) => ({
  id: e.key,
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
  it("nunca cambian de músculo principal ni de patrón (todo el catálogo, los 4 casos)", () => {
    for (const c of cases)
      for (const ex of catalog.filter((e) => e.safety && c.needs(e)))
        for (const alt of replacementCandidates(src(ex), catalog, c.ctx, { prefer: c.prefer })) {
          expect(alt.primaryMuscle, `${ex.name} → ${alt.name}`).toBe(ex.primaryMuscle)
          expect(alt.safety?.pattern, `${ex.name} → ${alt.name}`).toBe(ex.safety?.pattern)
        }
  })

  it("los casos que vio la app con el pedido de Sofía", () => {
    const home = cases[0] as Case
    const first = (key: string) =>
      replacementCandidates(src(byId.get(key) as CatalogExercise), catalog, home.ctx, { prefer: home.prefer })[0]?.name
    // Extensión de cuádriceps no tiene par con mancuernas: se propone quitar, no una abducción de cadera.
    expect(first("extension-de-cuadriceps")).toBeUndefined()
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
      if (!alts.length) return "**quitar** (no hay del mismo músculo y patrón)"
      const [a, b] = alts
      return `${a?.name}${b ? ` · luego ${b.name}` : ""}`
    }
    const lines = [
      "# Reemplazos de ejercicios: tabla de revisión",
      "",
      "Generada con `REEMPLAZOS_MD=../../docs/REEMPLAZOS.md pnpm --filter @easygym/shared test swap` a partir del catálogo",
      "real y la regla de `packages/shared/src/ai/swap.ts`:",
      "",
      "- **Regla dura:** el reemplazo trabaja el mismo músculo principal con el mismo patrón de movimiento y le sirve al",
      "  cliente (equipo, nivel, lesiones, impacto). Si no hay ninguno, se propone quitar el ejercicio; no se inventa.",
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
      "## Para revisar",
      "",
      "- **Dominadas en casa.** En el catálogo, las dominadas son «peso corporal», pero necesitan una barra fija. En",
      "  casa con mancuernas, el jalón pasa a «Dominadas con agarre supino». ¿Se marca el equipo como «otro» (barra",
      "  fija) para que en casa se proponga quitar el jalón?",
      "- **Dolor de hombro y empujes de pecho.** El press de pecho con banda pasa el filtro porque su carga de hombro",
      "  está bajo el umbral (2). Revisar con un entrenador si en dolor de hombro conviene quitar todo empuje.",
      "- **Lo que se quita.** «Hiperextensiones en banco romano» y «Extensión de cuádriceps» no tienen par en casa con",
      "  mancuernas: se proponen quitar. Si se quiere un par, hay que agregarlo al catálogo (mismo músculo y patrón).",
      "- **Catálogo nuevo:** «Sentadilla goblet con mancuerna» y «Sentadilla con mancuernas» (antes, con solo",
      "  mancuernas, las sentadillas caían a «Sentadilla libre»).",
      "",
    ]
    writeFileSync(process.env.REEMPLAZOS_MD as string, lines.join("\n"))
  })
})
