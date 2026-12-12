/**
 * Lo que se escribe en el log pasa por aquí: ningún secreto sale, aunque llegue dentro del mensaje de un
 * error de terceros (un driver, el SDK de un proveedor, nodemailer).
 *
 * Siempre: los valores de las variables de entorno con secretos, la contraseña de una URL
 * (`postgres://u:clave@`, `smtps://u:clave@`), `Bearer …`, claves privadas PEM y claves con forma de API key.
 * En producción además los enlaces que dan acceso (restablecer contraseña, verificar el correo, aceptar una
 * invitación): si falta SMTP_URL el correo se escribe en el log, y el enlace sería tomar la cuenta. En
 * desarrollo se dejan: el e2e los lee del log.
 */
const SECRET_NAME = /(SECRET|KEY|TOKEN|PASSWORD|PASS)$/
const URL_VARS = ["DATABASE_URL", "SMTP_URL"]

export function redactor(env: NodeJS.ProcessEnv, opts: { production: boolean }) {
  const values = new Set<string>()
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue
    if (SECRET_NAME.test(name) && value.length >= 8) values.add(value)
    if (URL_VARS.includes(name)) {
      try {
        const u = new URL(value)
        if (u.password) values.add(decodeURIComponent(u.password))
      } catch {}
    }
  }
  // Los más largos primero: un secreto puede contener a otro.
  const exact = [...values].sort((a, b) => b.length - a.length)
  return (text: string) => {
    let out = text
    for (const v of exact) out = out.split(v).join("***")
    out = out
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi, "$1***@")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[clave privada]")
      .replace(/\b(sk|rk|pk)-[A-Za-z0-9_-]{16,}/g, "$1-***")
      .replace(/("private_key"\s*:\s*")[^"]*"/g, '$1***"')
    if (opts.production)
      out = out
        .replace(/([?&](?:token|code|secret|password)=)[^&\s"'<>]+/gi, "$1***")
        .replace(/(\/invitacion\/)[^\s"'<>/?#]+/g, "$1***")
    return out
  }
}
