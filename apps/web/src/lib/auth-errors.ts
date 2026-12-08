/**
 * Errores de `/api/auth/*` (Better Auth) para la persona. La API los manda con el formato de
 * siempre (`{ error: { code, message, reason } }`, mensaje en español y el código de Better
 * Auth en `reason`); un Better Auth sin envolver manda `{ code, message }` en inglés.
 */
export type AuthErrorLike =
  | {
      status?: number
      code?: string
      message?: string
      error?: { code?: string; reason?: string; message?: string; details?: unknown }
    }
  | null
  | undefined

const BY_REASON: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Correo o contraseña incorrectos.",
  USER_ALREADY_EXISTS: "Ya hay una cuenta con ese correo. Entra con tu contraseña.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Ya hay una cuenta con ese correo. Entra con tu contraseña.",
  PASSWORD_TOO_SHORT: "La contraseña debe tener al menos 8 caracteres.",
  PASSWORD_TOO_LONG: "La contraseña es demasiado larga.",
  INVALID_PASSWORD: "La contraseña no es correcta.",
  INVALID_TOKEN: "El enlace venció o ya se usó. Pide uno nuevo.",
}

export function authErrorReason(e: AuthErrorLike): string | null {
  return e?.error?.reason ?? e?.code ?? null
}

/** El texto para mostrar; `null` sin error. */
export function authErrorText(e: AuthErrorLike, fallback = "No se pudo completar. Intenta de nuevo."): string | null {
  if (!e) return null
  if (!e.status) return "No se pudo conectar con el servidor. Revisa tu conexión."
  const reason = authErrorReason(e)
  if (reason && BY_REASON[reason]) return BY_REASON[reason]
  if (e.error?.message) return e.error.message
  if (e.status === 401) return BY_REASON.INVALID_EMAIL_OR_PASSWORD as string
  if (e.status === 429) return "Demasiados intentos. Espera un momento y vuelve a intentar."
  return fallback
}
