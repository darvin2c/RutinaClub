import type { ErrorCode } from "./http"

/** Mensajes en español para los códigos de error de Better Auth. */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Correo o contraseña incorrectos.",
  INVALID_PASSWORD: "La contraseña no es correcta.",
  INVALID_EMAIL: "Escribe un correo válido.",
  PASSWORD_TOO_SHORT: "La contraseña debe tener al menos 8 caracteres.",
  PASSWORD_TOO_LONG: "La contraseña es demasiado larga (máximo 128 caracteres).",
  USER_ALREADY_EXISTS: "Ya existe una cuenta con ese correo. Inicia sesión.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Ya existe una cuenta con ese correo. Usa otro o inicia sesión.",
  INVALID_TOKEN: "El enlace no es válido o ya se usó. Pide uno nuevo.",
  TOKEN_EXPIRED: "El enlace venció. Pide uno nuevo.",
  EMAIL_ALREADY_VERIFIED: "Tu correo ya está confirmado.",
  EMAIL_NOT_VERIFIED: "Primero confirma tu correo.",
  USER_NOT_FOUND: "No encontramos esa cuenta.",
  USER_EMAIL_NOT_FOUND: "No encontramos esa cuenta.",
  CREDENTIAL_ACCOUNT_NOT_FOUND: "Esta cuenta no tiene contraseña.",
  ACCOUNT_NOT_FOUND: "No encontramos esa cuenta.",
  SESSION_EXPIRED: "Tu sesión venció. Vuelve a iniciar sesión.",
  SESSION_NOT_FRESH: "Por seguridad, vuelve a iniciar sesión e inténtalo otra vez.",
  FAILED_TO_CREATE_USER: "No se pudo crear la cuenta. Intenta de nuevo.",
  FAILED_TO_CREATE_SESSION: "No se pudo iniciar sesión. Intenta de nuevo.",
  FAILED_TO_UPDATE_USER: "No se pudo guardar. Intenta de nuevo.",
  FAILED_TO_GET_SESSION: "No se pudo leer tu sesión. Vuelve a iniciar sesión.",
  INVALID_ORIGIN: "Este sitio no tiene permiso para usar la cuenta.",
  MISSING_OR_NULL_ORIGIN: "Este sitio no tiene permiso para usar la cuenta.",
  INVALID_CALLBACK_URL: "El enlace de regreso no está permitido.",
  INVALID_REDIRECT_URL: "El enlace de regreso no está permitido.",
  CROSS_SITE_NAVIGATION_LOGIN_BLOCKED: "Por seguridad, inicia sesión desde la página de Rutina Club.",
  VALIDATION_ERROR: "Revisa los datos.",
  MISSING_FIELD: "Falta un dato obligatorio.",
  BODY_MUST_BE_AN_OBJECT: "Revisa los datos.",
  FIELD_NOT_ALLOWED: "Ese dato no se puede cambiar aquí.",
  UNAUTHORIZED: "Inicia sesión para continuar.",
  OWNS_ORGANIZATIONS: "Antes de eliminar tu cuenta, pasa la organización a otra persona o elimínala.",
  FAILED_TO_DELETE_USER: "No se pudo eliminar la cuenta. Intenta de nuevo.",
  USER_ALREADY_HAS_PASSWORD: "Tu cuenta ya tiene contraseña.",
}

const BY_STATUS: Record<number, { code: ErrorCode; message: string }> = {
  400: { code: "invalid", message: "Revisa los datos." },
  401: { code: "unauthenticated", message: "Inicia sesión para continuar." },
  403: { code: "forbidden", message: "No tienes permiso para esto." },
  404: { code: "not_found", message: "Esta ruta no existe." },
  409: { code: "conflict", message: "Ya existe." },
  429: { code: "limit_reached", message: "Demasiados intentos. Espera un momento." },
}

/**
 * Convierte la respuesta de error de Better Auth (`{ code, message }` en inglés) al formato de la API
 * (`{ error: { code, message } }` en español). Conserva `code` y `message` arriba por compatibilidad,
 * ya traducidos, y el código original en `error.reason`.
 */
export async function translateAuthError(res: Response): Promise<Response> {
  if (res.status < 400 || res.status >= 500) return res
  let original: { code?: string; message?: string; orgs?: unknown } = {}
  if ((res.headers.get("content-type") ?? "").includes("json")) {
    try {
      original = (await res.clone().json()) as typeof original
    } catch {}
  }
  const reason = original.code ?? null
  // Better Auth responde 422 cuando el correo ya existe: para la API es un conflicto (409).
  const status = res.status === 422 ? (reason?.startsWith("USER_ALREADY_EXISTS") ? 409 : 400) : res.status
  const base = BY_STATUS[status] ?? { code: "invalid" as ErrorCode, message: "No se pudo completar. Intenta de nuevo." }
  const message = (reason && MESSAGES[reason]) || base.message
  const headers = new Headers(res.headers)
  headers.set("content-type", "application/json; charset=utf-8")
  headers.delete("content-length")
  return new Response(
    JSON.stringify({
      error: {
        code: base.code,
        message,
        ...(reason ? { reason } : {}),
        // Eliminar cuenta siendo dueño: las organizaciones que debe pasar o eliminar antes.
        ...(reason === "OWNS_ORGANIZATIONS" ? { details: { orgs: original.orgs ?? [] } } : {}),
      },
      code: reason,
      message,
    }),
    { status, headers },
  )
}
