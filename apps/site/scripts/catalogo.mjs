// Cifras del catálogo real que usa la IA, contadas del seed de @easygym/db (packages/db/seed/data) en cada build.
// Las usan astro.config.mjs (las guías en Markdown) y check.mjs. Las páginas las toman de src/lib/site.ts (CATALOGO),
// que lee los mismos JSON. En el Markdown se escriben {{ejercicios}} y {{alimentos}}.
import { readFileSync } from "node:fs"

const seed = new URL("../../../packages/db/seed/data/", import.meta.url)
const contar = (archivo) => JSON.parse(readFileSync(new URL(archivo, seed), "utf8")).length

export const catalogo = { ejercicios: contar("exercises.json"), alimentos: contar("foods.json") }

/** Cambia {{ejercicios}} y {{alimentos}} por las cifras del catálogo. */
export const conCifras = (texto, c = catalogo) =>
  texto.replace(/\{\{(ejercicios|alimentos)\}\}/g, (_, k) => String(c[k]))

/** Plugin de Sätteri (el procesador de Markdown de Astro): aplica conCifras a los textos de las guías. */
export const cifrasEnMarkdown = {
  name: "cifras-del-catalogo",
  text(nodo, ctx) {
    const valor = conCifras(nodo.value)
    if (valor !== nodo.value) ctx.replaceNode(nodo, { type: "text", value: valor })
  },
}
