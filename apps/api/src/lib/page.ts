import type { Context } from "hono"
import { z } from "zod"
import { invalid } from "./http"

/** Cursor opaco para paginar (JSON en base64url). */
export const encodeCursor = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")

export function decodeCursor<S extends z.ZodType>(
  raw: string | undefined,
  schema: S,
  field = "cursor",
): z.infer<S> | null {
  if (!raw) return null
  try {
    const parsed = schema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")))
    if (parsed.success) return parsed.data
  } catch {}
  throw invalid("El cursor de la página no es válido.", [{ path: field, message: "Cursor no válido" }])
}

/** `limit` de una lista: entero entre 1 y `max`, por defecto `def`. */
export const zLimit = (def: number, max: number) =>
  z.coerce
    .number()
    .int("El límite debe ser un número entero.")
    .min(1, "El límite mínimo es 1.")
    .max(max, `El límite máximo es ${max}.`)
    .default(def)

/** Cabecera `X-Next-Cursor` con la página siguiente (si hay). */
export function setNextCursor(c: Context, cursor: string | null) {
  if (cursor) c.header("X-Next-Cursor", cursor)
}

export const offsetCursor = z.object({ o: z.number().int().min(0) })
export const timeCursor = z.object({ t: z.string(), id: z.string() })

/** Escapa `%`, `_` y `\` para buscar el texto tal cual con LIKE/ILIKE. */
export const likeEscape = (text: string) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`)
