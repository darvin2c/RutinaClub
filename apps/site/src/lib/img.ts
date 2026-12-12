import type { ImageMetadata } from "astro"

type Mod = { default: ImageMetadata }
// Capturas reales de la app con IA (docs/app-ia/capturas: la mitad de la app real, sin el prototipo).
const ia = import.meta.glob<Mod>("../assets/ia/*.webp", { eager: true })
// Capturas reales de la app del cliente (foto del plato, progreso, sesión), grabadas en el emulador.
const apps = import.meta.glob<Mod>("../assets/app/*.webp", { eager: true })
const fotos = import.meta.glob<Mod>("../assets/fotos/*.{jpg,webp}", { eager: true })
// Capturas reales del panel web (apps/web/docs/revision), a 1440 px en claro.
const paneles = import.meta.glob<Mod>("../assets/panel/*.webp", { eager: true })

function pick(set: Record<string, Mod>, name: string): ImageMetadata | undefined {
  return Object.entries(set).find(([k]) => k.replace(/\.(webp|jpg)$/, "").endsWith(`/${name}`))?.[1].default
}

/** Captura real de la app Android: primero las de la app con IA (assets/ia), después las del cliente (assets/app). */
export const app = (name: string): ImageMetadata => {
  const hit = pick(ia, name) ?? pick(apps, name)
  if (!hit) throw new Error(`Falta la captura ${name}`)
  return hit
}
/** Fotografía con licencia libre (créditos en CREDITOS.md). */
export const foto = (name: string): ImageMetadata => {
  const hit = pick(fotos, name)
  if (!hit) throw new Error(`Falta la foto ${name}`)
  return hit
}
/** Captura real del panel web. */
export const panel = (name: string): ImageMetadata => {
  const hit = pick(paneles, name)
  if (!hit) throw new Error(`Falta la captura del panel ${name}`)
  return hit
}
