import { brandColorCss, brandPalette, DEFAULT_BRAND_COLOR, normalizeBrandColor } from "@easygym/shared"

/** El color con el que nace un gym: el naranja de Rutina Club (el default de la base de datos). */
export { DEFAULT_BRAND_COLOR }

/** Los 12 colores sugeridos: el naranja de Rutina Club de fábrica y los del prototipo (de sallca). */
export const SUGGESTED_COLORS: { hex: string; label: string }[] = [
  { hex: DEFAULT_BRAND_COLOR, label: "Naranja Rutina Club, de fábrica" },
  { hex: "#2563eb", label: "Azul" },
  { hex: "#0e7490", label: "Turquesa" },
  { hex: "#14b8a6", label: "Aguamarina" },
  { hex: "#38bdf8", label: "Celeste" },
  { hex: "#1e3a8a", label: "Azul marino" },
  { hex: "#15803d", label: "Verde" },
  { hex: "#6ee7b7", label: "Menta" },
  { hex: "#a78bfa", label: "Lila" },
  { hex: "#7c3aed", label: "Morado" },
  { hex: "#db2777", label: "Rosa" },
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
