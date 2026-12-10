export type Config = {
  port: number
  /** URL pública de la API, para armar enlaces de archivos, logos y correos. */
  publicUrl: string
  webOrigin: string
  production: boolean
  authSecret: string
  /** Límite de tamaño de cada imagen subida. */
  maxUploadBytes: number
  /** Límite del cuerpo JSON. */
  maxJsonBytes: number
  /** Leer la IP de `X-Forwarded-For` (solo detrás de un proxy propio). */
  trustProxy: boolean
  /** Cada cuánto se manda un latido en las conexiones SSE. */
  sseHeartbeatMs: number
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 8787)
  const publicUrl = (env.PUBLIC_API_URL || env.BETTER_AUTH_URL || `http://localhost:${port}`).replace(/\/$/, "")
  const production = env.NODE_ENV === "production"
  const authSecret = env.BETTER_AUTH_SECRET || ""
  if (production && authSecret.length < 32) throw new Error("BETTER_AUTH_SECRET debe tener al menos 32 caracteres.")
  return {
    port,
    publicUrl,
    webOrigin: (env.WEB_ORIGIN || "http://localhost:3000").replace(/\/$/, ""),
    production,
    authSecret: authSecret || "easygym-solo-desarrollo-no-usar-en-produccion-0000",
    maxUploadBytes: 10 * 1024 * 1024,
    maxJsonBytes: 1024 * 1024,
    trustProxy: env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true",
    sseHeartbeatMs: 25_000,
  }
}
