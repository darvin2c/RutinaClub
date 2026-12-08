// Lee la sección "S - Alimentos preparados" del texto extraído del PDF de las TPCA 2023.
// El texto viene en columnas desalineadas: cada preparación aparece en varias muestras (filas con el mismo
// nombre), el código (SE 1, SS 92…) suele ir en una fila aparte y algunos nombres se parten en dos líneas.
// Aquí se juntan las muestras por nombre y se promedian.

import { resolve } from "node:path"
import { atwater, readText, repoRoot, slugify } from "./lib.ts"

export type InsSubgroup = "entradas" | "segundos" | "refrescos" | "bebidas_desayuno" | "postres"

export type InsDish = {
  name: string
  code: string | null
  subgroup: InsSubgroup
  samples: number
  kcal: number
  proteinG: number
  fatG: number
  carbsG: number
  fiberG: number
}

type Sample = { kcal: number; proteinG: number; fatG: number; carbsG: number; fiberG: number }

const HEADINGS: Record<string, InsSubgroup> = {
  ENTRADAS: "entradas",
  SEGUNDOS: "segundos",
  REFRESCOS: "refrescos",
  "BEBIDAS PARA DESAYUNO": "bebidas_desayuno",
  POSTRES: "postres",
}

const NOISE =
  /Energía|<[A-Z ]+>|CÓDIGO|NOMBRE DE LAS|^\s*kcal\s|ALIMENTOS PREPARADOS|Centro Nacional|TABLAS PERUANAS|Composición en|INSTITUTO|INSTIT|totales\s*$|^\s*[A-E]\s*$/

const CODE = /^\s*(S[EBSRP])\s*(\d+)\b/
const NUM = /^-?\d+(?:\.\d+)?$/

/** Separa "nombre  n n n …" en nombre y números (al menos 10 números seguidos al final). */
function splitLine(line: string): { name: string; nums: number[] } {
  // Al final de la fila vienen la letra de la muestra (A–E) y a veces otra vez el código.
  const body = line.replace(/\s+S[EBSRP]\s*\d+\s*$/, "").replace(/\s+[A-E]\s*$/, "")
  const tokens = body.trim().split(/\s+/).filter(Boolean)
  let i = tokens.length
  while (i > 0 && NUM.test(tokens[i - 1] ?? "")) i--
  const nums = tokens.slice(i).map(Number)
  if (nums.length < 10) return { name: line.trim(), nums: [] }
  return { name: tokens.slice(0, i).join(" "), nums }
}

function cleanName(name: string): string {
  return name
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/[*]/g, "")
    .replace(/\s+\d+$/, "")
    .replace(/[\s,]+$/, "")
    .trim()
}

function groupKey(subgroup: InsSubgroup, name: string): string {
  return `${subgroup}|${slugify(name)}`
}

/** Revisa que la muestra tenga sentido: kJ ≈ kcal·4,184 y macros que expliquen las kcal. */
function plausible(nums: number[]): Sample | null {
  const [kcal, kj, , proteinG, fatG, carbsTotal, carbsAvl, fiberG] = nums
  if (kcal === undefined || kj === undefined || proteinG === undefined || fatG === undefined) return null
  if (carbsTotal === undefined || carbsAvl === undefined || fiberG === undefined) return null
  if (kcal <= 0 || Math.abs(kj - kcal * 4.184) > Math.max(6, kcal * 0.03)) return null
  // Primero los carbohidratos disponibles; si no cuadran, totales menos fibra (hay filas con el dato corrido).
  for (const carbsG of [carbsAvl, Math.max(0, carbsTotal - fiberG)]) {
    const est = atwater({ proteinG, carbsG, fatG }) + 2 * fiberG
    if (Math.abs(est - kcal) <= Math.max(8, kcal * 0.12)) return { kcal, proteinG, fatG, carbsG, fiberG }
  }
  return null
}

export function parseInsDishes(textPath = resolve(repoRoot, "data/ins/tpca2023-texto.txt")): {
  dishes: InsDish[]
  rejected: string[]
} {
  // El archivo viene en Latin-1 (Windows-1252).
  const lines = readText(textPath, "latin1").split(/\r?\n/)
  const start = lines.findIndex((l) => l.trim() === "ENTRADAS")
  const end = lines.findIndex((l, i) => i > start && l.trim() === "ANEXOS")
  if (start < 0 || end < 0) throw new Error("No encontré la sección S en el texto del INS")

  let subgroup: InsSubgroup = "entradas"
  let pending = "" // nombre leído en una línea sin números
  let lastName = "" // nombre de la última fila con números
  let lastKey = "" // clave de agrupación de esa fila
  let pendingCode: string | null = null
  let orphan: number[] | null = null // números que llegaron antes que su nombre

  const groups = new Map<string, { name: string; code: string | null; subgroup: InsSubgroup; samples: Sample[] }>()
  const rejected: string[] = []

  const add = (name: string, nums: number[], code: string | null) => {
    const clean = cleanName(name)
    if (!clean) return
    const key = groupKey(subgroup, clean)
    const sample = plausible(nums)
    let g = groups.get(key)
    if (!g) {
      g = { name: clean, code, subgroup, samples: [] }
      groups.set(key, g)
    }
    if (code && !g.code) g.code = code
    if (sample) g.samples.push(sample)
    else rejected.push(`${clean}: ${nums.slice(0, 9).join(" ")}`)
    lastName = clean
    lastKey = key
  }

  for (let i = start; i < end; i++) {
    let line = lines[i] ?? ""
    const trimmed = line.trim()
    if (!trimmed) continue
    const heading = Object.keys(HEADINGS).find((h) => trimmed === h || trimmed.startsWith(`${h} `))
    if (heading) {
      subgroup = HEADINGS[heading] as InsSubgroup
      pending = ""
      lastName = ""
      // A veces la fila de números del primer plato del subgrupo cae en la línea del título.
      const { nums } = splitLine(trimmed.slice(heading.length))
      orphan = nums.length ? nums : null
      continue
    }
    if (NOISE.test(line) || /^\d+\s+Centro/.test(trimmed) || /^\d+$/.test(trimmed)) continue

    let code: string | null = null
    const m = CODE.exec(line)
    if (m) {
      code = `${m[1]}${m[2]}`
      line = line.replace(CODE, "").replace(/\s+S[EBSRP]\s*\d+\s*$/, "")
      if (!line.trim()) {
        pendingCode = code
        continue
      }
    }

    const { name, nums } = splitLine(line)
    if (nums.length === 0 && orphan) {
      add(name, orphan, code)
      orphan = null
      continue
    }
    if (nums.length === 0) {
      // Línea solo con texto.
      const startsLower = /^[a-záéíóúñ(]/.test(name)
      if (startsLower && pending) pending = `${pending} ${name}`
      else if (startsLower && lastName && !pending) {
        // Continuación del nombre de la fila anterior: renombra ese grupo.
        const g = groups.get(lastKey)
        if (g && g.name === lastName) {
          const full = cleanName(`${lastName} ${name}`)
          const newKey = groupKey(g.subgroup, full)
          groups.delete(lastKey)
          const existing = groups.get(newKey)
          if (existing) existing.samples.push(...g.samples)
          else groups.set(newKey, { ...g, name: full })
          lastName = full
          lastKey = newKey
        }
      } else pending = name
      continue
    }

    let fullName = name
    if (!name) fullName = pending || lastName
    else if (/^[a-záéíóúñ(]/.test(name) && pending) fullName = `${pending} ${name}`
    add(fullName, nums, code ?? pendingCode)
    pending = ""
    pendingCode = null
  }

  const dishes: InsDish[] = []
  for (const g of groups.values()) {
    if (g.samples.length === 0) continue
    const avg = (f: keyof Sample) => g.samples.reduce((s, x) => s + x[f], 0) / g.samples.length
    dishes.push({
      name: g.name,
      code: g.code,
      subgroup: g.subgroup,
      samples: g.samples.length,
      kcal: avg("kcal"),
      proteinG: avg("proteinG"),
      fatG: avg("fatG"),
      carbsG: avg("carbsG"),
      fiberG: avg("fiberG"),
    })
  }
  return { dishes, rejected }
}
