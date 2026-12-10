import type { ImageMetadata } from "astro"

type Mod = { default: ImageMetadata }
const apps = import.meta.glob<Mod>("../assets/app/*.webp", { eager: true })
const panels = import.meta.glob<Mod>("../assets/panel/*.webp", { eager: true })
const fotos = import.meta.glob<Mod>("../assets/fotos/*.{jpg,webp}", { eager: true })

function pick(set: Record<string, Mod>, dir: string, name: string): ImageMetadata {
  const hit = Object.entries(set).find(([k]) => k.replace(/\.(webp|jpg)$/, "").endsWith(`/${name}`))
  if (!hit) throw new Error(`Falta la imagen ${dir}/${name}`)
  return hit[1].default
}

/** Captura de la app Android (1080 x 2340), grabada en el emulador. */
export const app = (name: string) => pick(apps, "app", name)
/** ¿Hay una captura del panel con este nombre? (para buscar la versión -oscuro) */
export const hayPanel = (name: string) => Object.keys(panels).some((k) => k.endsWith(`/${name}.webp`))
/** Captura del panel web (2880 x 1800, 1440 x 900 a 2x). */
export const panel = (name: string) => pick(panels, "panel", name)
/** Fotografía con licencia libre (créditos en CREDITOS.md). */
export const foto = (name: string) => pick(fotos, "fotos", name)
