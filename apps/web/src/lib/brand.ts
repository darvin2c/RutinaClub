import { brandColorCss, brandPalette, normalizeBrandColor } from "@easygym/shared"

/** El color con el que nace un gym (el de la base de datos), no el de la plataforma. */
export const DEFAULT_BRAND_COLOR = "#2563eb"

/** Los 12 colores sugeridos (los del prototipo, de sallca). */
export const SUGGESTED_COLORS: { hex: string; label: string }[] = [
  { hex: "#2563eb", label: "Azul, de fábrica" },
  { hex: "#0e7490", label: "Turquesa" },
  { hex: "#14b8a6", label: "Aguamarina" },
  { hex: "#38bdf8", label: "Celeste" },
  { hex: "#1e3a8a", label: "Azul marino" },
  { hex: "#15803d", label: "Verde" },
  { hex: "#6ee7b7", label: "Menta" },
  { hex: "#a78bfa", label: "Lila" },
  { hex: "#7c3aed", label: "Morado" },
  { hex: "#db2777", label: "Rosa" },
  { hex: "#ea580c", label: "Naranja" },
  { hex: "#334155", label: "Pizarra" },
]

const STYLE_ID = "org-brand"

/** Pone la paleta de la organización activa en `:root` (claro y `.dark`). */
export function applyBrandColor(color: string | null | undefined) {
  if (typeof document === "undefined") return
  const css = brandColorCss(normalizeBrandColor(color ?? "") ?? null)
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!css) {
    el?.remove()
    return
  }
  if (!el) {
    el = document.createElement("style")
    el.id = STYLE_ID
    document.head.appendChild(el)
  }
  el.textContent = css
}

/** El aviso del color elegido, como en el prototipo. */
export function brandWarning(hex: string): string | null {
  const p = brandPalette(hex)
  if (p.nearWhite) return "Es casi blanco: en botones y enlaces se usará un tono más oscuro para que se lea."
  if (p.reddish) return "Se parece al rojo de los avisos y errores. Puedes usarlo igual."
  return null
}
