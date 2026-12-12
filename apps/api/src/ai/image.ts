import sharp, { type Metadata, type SharpOptions } from "sharp"
import { HttpError, invalid } from "../lib/http"

/**
 * Lo que se decodifica, por formato real (los bytes, no el tipo que declara quien sube): un SVG, TIFF o GIF
 * no entra aunque venga como octet-stream. Tope de píxeles: un PNG de 10 MB puede ser una bomba de
 * descompresión (16k × 16k ≈ 1 GB al decodificarlo); el JPEG se reduce al cargar, así que admite más
 * (las cámaras de 108 MP). Y a lo más dos decodificaciones a la vez: la memoria del servidor es corta.
 */
const FORMATS: Record<string, number> = { jpeg: 120_000_000, png: 50_000_000, webp: 50_000_000, heif: 50_000_000 }
const unreadable = () => invalid("No pudimos leer la imagen. Usa una foto JPG, PNG, WebP o HEIC.")

async function checked(data: Uint8Array) {
  let meta: Metadata
  try {
    meta = await sharp(data).metadata()
  } catch {
    throw unreadable()
  }
  const max = FORMATS[meta.format ?? ""]
  if (!max) throw unreadable()
  if ((meta.width ?? 0) * (meta.height ?? 0) * (meta.pages ?? 1) > max)
    throw invalid("La imagen es demasiado grande. Prueba con una foto de la cámara o una captura.")
  return { meta, limitInputPixels: max }
}

let running = 0
const waiting: (() => void)[] = []
async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((resolve) => waiting.push(resolve))
  running++
  try {
    return await work()
  } finally {
    running--
    waiting.shift()?.()
  }
}

/** Decodifica con los controles de arriba; cualquier error de sharp sale como «no pudimos leer la imagen». */
function decode<T>(data: Uint8Array, work: (opts: SharpOptions, meta: Metadata) => Promise<T>) {
  return slot(async () => {
    const { meta, limitInputPixels } = await checked(data)
    try {
      return await work({ failOn: "error", limitInputPixels }, meta)
    } catch (e) {
      if (e instanceof HttpError) throw e
      throw unreadable()
    }
  })
}

/**
 * Normaliza la foto: rotación EXIF corregida, JPEG, lado mayor ≤ 1568 px.
 * Jev pide además lado ≥ 280 px: si es más chica se amplía.
 */
export async function normalizeImage(data: Uint8Array): Promise<{ data: Uint8Array; width: number; height: number }> {
  return decode(data, async (opts, meta) => {
    let pipeline = sharp(data, opts).rotate()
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
  })
}

/** Imágenes subidas que no van a la IA (logo, check-in): se guardan normalizadas igual. */
export async function normalizeUpload(data: Uint8Array, maxSide = 1568) {
  return decode(data, async (opts) => {
    const out = await sharp(data, opts)
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer()
    return new Uint8Array(out)
  })
}

/** Foto de perfil: cuadrada (recorta al centro), 512 px, JPEG. */
export async function normalizeAvatar(data: Uint8Array) {
  return decode(data, async (opts) => {
    const out = await sharp(data, opts)
      .rotate()
      .resize({ width: 512, height: 512, fit: "cover", position: "attention" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer()
    return new Uint8Array(out)
  })
}

/** Logo: PNG para conservar la transparencia. */
export async function normalizeLogo(data: Uint8Array) {
  return decode(data, async (opts) => {
    const out = await sharp(data, opts)
      .rotate()
      .resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer()
    return new Uint8Array(out)
  })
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
