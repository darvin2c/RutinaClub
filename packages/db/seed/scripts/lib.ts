import { readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))

/** Raíz del repo (packages/db/seed/scripts → ../../../..) */
export const repoRoot = resolve(here, "../../../..")
export const dataDir = resolve(here, "../data")
export const recipesDir = resolve(here, "recipes")

export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/¼/g, "cuarto")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10
}

export function readText(path: string, encoding: BufferEncoding = "utf8"): string {
  return readFileSync(path, encoding)
}

const LINE_WIDTH = 120

/**
 * JSON con 2 espacios, igual que lo deja `biome format` (lineWidth 120): los arreglos de valores simples
 * van en una línea si caben; los objetos siempre en varias líneas.
 */
export function toJson(value: unknown, indent = "", prefixLen = 0): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]"
    const inner = `${indent}  `
    if (value.every((v) => v === null || typeof v !== "object")) {
      const flat = `[${value.map((v) => JSON.stringify(v)).join(", ")}]`
      if (indent.length + prefixLen + flat.length + 1 <= LINE_WIDTH) return flat
    }
    return `[\n${value.map((v) => inner + toJson(v, inner)).join(",\n")}\n${indent}]`
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined)
    if (entries.length === 0) return "{}"
    const inner = `${indent}  `
    const body = entries.map(([k, v]) => {
      const prefix = `${JSON.stringify(k)}: `
      return `${inner}${prefix}${toJson(v, inner, prefix.length)}`
    })
    return `{\n${body.join(",\n")}\n${indent}}`
  }
  return JSON.stringify(value)
}

export function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${toJson(value)}\n`, "utf8")
}

/** Evita claves repetidas: la segunda "x" pasa a "x-2", etc. */
export function uniqueKey(base: string, used: Set<string>): string {
  let key = base
  let n = 2
  while (used.has(key)) key = `${base}-${n++}`
  used.add(key)
  return key
}

/** kcal estimadas por Atwater general (4/4/9). */
export function atwater(p: { proteinG: number; carbsG: number; fatG: number }): number {
  return 4 * p.proteinG + 4 * p.carbsG + 9 * p.fatG
}
