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

/** Foto de perfil: cuadrada (recorta al centro), 512 px, JPEG. */
export async function normalizeAvatar(data: Uint8Array) {
  try {
    const out = await sharp(data, { failOn: "error" })
      .rotate()
      .resize({ width: 512, height: 512, fit: "cover", position: "attention" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer()
    return new Uint8Array(out)
  } catch {
    throw invalid("No pudimos leer la imagen. Usa un JPG, PNG, WebP o HEIC.")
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

/**
 * Copia para Jev: JPEG baseline (sin progresivo) con lado mayor ≤ `maxSide` y lado menor ≥ 280 px.
 * Una imagen más chica gasta menos tokens: a 1024 px la foto cuesta ~45 % menos que a 1568 px
 * sin perder aciertos (medido con fotos reales de platos peruanos).
 */
export async function imageForClassifier(jpeg: Uint8Array, maxSide = 1024): Promise<Uint8Array> {
  const meta = await sharp(jpeg).metadata()
  const w = meta.width ?? 0
  const h = meta.height ?? 0
  let pipeline = sharp(jpeg)
  if (Math.max(w, h) > maxSide) {
    const scale = maxSide / Math.max(w, h)
    // Sin bajar el lado menor de 280 px (mínimo de Jev).
    const s = Math.max(scale, 280 / Math.min(w, h))
    pipeline = pipeline.resize({ width: Math.round(w * s), height: Math.round(h * s) })
  }
  const out = await pipeline.jpeg({ quality: 88, progressive: false, mozjpeg: false }).toBuffer()
  return new Uint8Array(out)
}
