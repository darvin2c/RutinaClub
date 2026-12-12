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
  /**
   * Cabecera de la que sale la IP de quien pide (solo detrás de un proxy de confianza), en minúsculas:
   * `cf-connecting-ip` detrás de Cloudflare Tunnel, `x-forwarded-for` detrás de un proxy propio.
   * `null`: la IP de la conexión.
   */
  clientIpHeader: string | null
  /** Cada cuánto se manda un latido en las conexiones SSE. */
  sseHeartbeatMs: number
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 8787)
  const publicUrl = (env.PUBLIC_API_URL || env.BETTER_AUTH_URL || `http://localhost:${port}`).replace(/\/$/, "")
  const production = env.NODE_ENV === "production"
  const authSecret = env.BETTER_AUTH_SECRET || ""
  if (production && authSecret.length < 32) throw new Error("BETTER_AUTH_SECRET debe tener al menos 32 caracteres.")
  // En producción sin estas dos, la API arrancaría con localhost: CORS, enlaces de correo y archivos rotos sin aviso.
  if (production && !env.WEB_ORIGIN) throw new Error("Falta WEB_ORIGIN (el origen del panel, infra/prod/.env.example).")
  if (production && !env.PUBLIC_API_URL && !env.BETTER_AUTH_URL)
    throw new Error("Falta PUBLIC_API_URL o BETTER_AUTH_URL (la dirección pública de la API).")
  return {
    port,
    publicUrl,
    webOrigin: (env.WEB_ORIGIN || "http://localhost:3000").replace(/\/$/, ""),
    production,
    authSecret: authSecret || "easygym-solo-desarrollo-no-usar-en-produccion-0000",
    maxUploadBytes: 10 * 1024 * 1024,
    maxJsonBytes: 1024 * 1024,
    clientIpHeader:
      env.CLIENT_IP_HEADER?.trim().toLowerCase() ||
      (env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true" ? "x-forwarded-for" : null),
    sseHeartbeatMs: 25_000,
  }
}
