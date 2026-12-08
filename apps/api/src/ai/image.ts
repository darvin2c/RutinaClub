import sharp from "sharp"
import { invalid } from "../lib/http"

/**
 * Normaliza la foto: rotación EXIF corregida, JPEG, lado mayor ≤ 1568 px.
 * Jev pide además lado ≥ 280 px: si es más chica se amplía.
 */
export async function normalizeImage(data: Uint8Array): Promise<{ data: Uint8Array; width: number; height: number }> {
  try {
    let pipeline = sharp(data, { failOn: "error" }).rotate()
    const meta = await sharp(data).metadata()
    const rotated = (meta.orientation ?? 1) >= 5
    const w = (rotated ? meta.height : meta.width) ?? 0
    const h = (rotated ? meta.width : meta.height) ?? 0
    if (!w || !h) throw new Error("sin tamaño")
    const small = Math.min(w, h)
    if (Math.max(w, h) > 1568) {
      pipeline = pipeline.resize({ width: 1568, height: 1568, fit: "inside" })
    } else if (small < 280) {
      const scale = 280 / small
      pipeline = pipeline.resize({ width: Math.round(w * scale), height: Math.round(h * scale) })
    }
    const { data: out, info } = await pipeline
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer({ resolveWithObject: true })
    return { data: new Uint8Array(out), width: info.width, height: info.height }
  } catch {
    throw invalid("No pudimos leer la imagen. Usa una foto JPG, PNG o WebP.")
  }
}

/** Imágenes subidas que no van a la IA (logo, check-in): se guardan normalizadas igual. */
export async function normalizeUpload(data: Uint8Array, maxSide = 1568) {
  try {
    const out = await sharp(data, { failOn: "error" })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer()
    return new Uint8Array(out)
  } catch {
    throw invalid("No pudimos leer la imagen. Usa una foto JPG, PNG o WebP.")
  }
}

/** Logo: PNG para conservar la transparencia. */
export async function normalizeLogo(data: Uint8Array) {
  try {
    const out = await sharp(data, { failOn: "error" })
      .rotate()
      .resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer()
    return new Uint8Array(out)
  } catch {
    throw invalid("No pudimos leer la imagen. Usa un PNG, JPG o WebP.")
  }
}
