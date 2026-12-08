import { invalid } from "./http"

const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]

/** Valida una imagen subida por multipart (JPEG/PNG/WebP/HEIC ≤ 10 MB) y devuelve sus bytes. */
export async function readImageFile(value: unknown, maxBytes: number, field = "file"): Promise<Uint8Array> {
  if (!value || typeof value === "string" || typeof (value as Blob).arrayBuffer !== "function")
    throw invalid("Adjunta una imagen.", [{ path: field, message: "Falta la imagen" }])
  const file = value as File
  if (file.size > maxBytes) throw invalid("La imagen pesa más de 10 MB.", [{ path: field, message: "Muy pesada" }])
  if (file.type && !ALLOWED.includes(file.type.toLowerCase()) && file.type !== "application/octet-stream")
    throw invalid("Usa una imagen JPG, PNG, WebP o HEIC.", [{ path: field, message: "Formato no permitido" }])
  return new Uint8Array(await file.arrayBuffer())
}
