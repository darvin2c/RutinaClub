// Apariencia del avatar de easyGym: figura de arcilla satinada (tono sobre tono, sin rasgos realistas) y una capa de
// resaltado que la app tiñe con el color de la marca. El equipo conserva los materiales físicos de tenset.

import { CanvasTexture, Color, type Material, MeshPhysicalMaterial, SRGBColorSpace } from "three"

import { DEFAULT_BRAND, HIGHLIGHT } from "./constants.ts"

export { DEFAULT_BRAND, HIGHLIGHT }

/** Opacidad del resaltado: músculo principal y secundarios (los secundarios quedan como un tinte sobre la arcilla). */
export const MASK_ALPHA = { primary: 1, secondary: 0.5 }

const CLAY = {
  skin: "#c9c0b6", // arcilla cálida
  shorts: "#8f877e", // misma familia, más oscuro: separa sin cortar la figura
  hair: "#6f6861", // pelo esculpido, sin mechones realistas
}

function physical(name: string, o: ConstructorParameters<typeof MeshPhysicalMaterial>[0]): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial(o)
  m.name = name
  return m
}

/** Satinado tipo arcilla: rugosidad media, brillo de terciopelo en los bordes (sheen) y una capa muy leve. */
const satin = (color: string, roughness: number) => ({
  color: new Color(color),
  roughness,
  metalness: 0,
  sheen: 0.4,
  sheenColor: new Color("#fff6ec"),
  sheenRoughness: 0.55,
  clearcoat: 0.06,
  clearcoatRoughness: 0.6,
})

export const clay = {
  skin: () => physical("arcilla", satin(CLAY.skin, 0.56)),
  shorts: () => physical("short", satin(CLAY.shorts, 0.68)),
  hair: () => physical("pelo", satin(CLAY.hair, 0.62)),
}

/**
 * Capa de resaltado: se dibuja sobre la misma malla (misma geometría, mismo esqueleto y correctivos). Blanco por la
 * máscara: el alfa vale 1 en el músculo principal y MASK_ALPHA.secondary en los secundarios, con bordes suaves.
 * baseColorFactor = marca; emissiveFactor = marca × pulso (la app lo sube en la fase concéntrica). En la piel la
 * máscara es una textura; en el short es el alfa de COLOR_0.
 */
export function highlightMaterial(mask: CanvasTexture | null, brand = DEFAULT_BRAND): MeshPhysicalMaterial {
  const m = physical(mask ? HIGHLIGHT : `${HIGHLIGHT}_short`, {
    ...satin(brand, 0.5),
    map: mask,
    emissive: new Color(brand),
    emissiveMap: mask,
    emissiveIntensity: 0,
    transparent: true,
    depthWrite: false,
    vertexColors: !mask,
  })
  m.sheen = 0.35
  return m
}

/** Copia del material del equipo de tenset que el exportador glTF entiende (sin relieve de moleteado). */
export function equipmentMaterial(src: Material, index: number): Material {
  const s = src as MeshPhysicalMaterial
  if (!s.isMeshStandardMaterial) return src
  const m = s.clone()
  m.bumpMap = null
  m.bumpScale = 1 // si no, el exportador declara EXT_materials_bump sin textura
  m.name = `equipo_${index}`
  return m
}

export function maskTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(canvas)
  t.flipY = false // UV de glTF
  t.colorSpace = SRGBColorSpace
  t.name = "mascara_musculos"
  return t
}
