import type { Context, MiddlewareHandler } from "hono"
import type { ContentfulStatusCode } from "hono/utils/http-status"
import { z } from "zod"

// Mensajes de validación de zod en español (los esquemas propios ya traen los suyos).
z.config(z.locales.es())

export type ErrorCode =
  | "invalid"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "limit_reached"
  | "mail_failed"

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  invalid: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  payload_too_large: 413,
  limit_reached: 429,
  // El correo no salió (el SMTP no respondió o lo rechazó): lo guardado queda, se puede reenviar.
  mail_failed: 502,
}

export class HttpError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
  }
  get status() {
    return STATUS[this.code]
  }
}

export const invalid = (message = "Revisa los datos.", details?: unknown) => new HttpError("invalid", message, details)
export const forbidden = (message = "No tienes permiso para esto.") => new HttpError("forbidden", message)
export const notFound = (message = "No lo encontramos.") => new HttpError("not_found", message)
export const conflict = (message: string) => new HttpError("conflict", message)

export function errorBody(err: HttpError) {
  return { error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } }
}

function zodDetails(error: z.ZodError) {
  return error.issues.map((i) => ({ path: i.path.join("."), message: i.message }))
}

export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value)
  if (!result.success) throw invalid("Revisa los datos.", zodDetails(result.error))
  return result.data
}

export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let json: unknown
  try {
    json = await c.req.json()
  } catch {
    throw invalid("El cuerpo debe ser JSON.")
  }
  return parseWith(schema, json)
}

export function query<S extends z.ZodType>(c: Context, schema: S): z.infer<S> {
  return parseWith(schema, c.req.query())
}

export const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD")
export const zBoolString = z
  .enum(["true", "false", "1", "0"])
  .optional()
  .transform((v) => v === "true" || v === "1")

/**
 * Ruta que se retira (docs/API-IA.md §13): responde igual, con `Deprecation: true`, hasta que la app y el panel
 * nuevos dejen de usarla y pase a 404.
 */
export const deprecated: MiddlewareHandler = async (c, next) => {
  await next()
  c.res.headers.set("Deprecation", "true")
}
