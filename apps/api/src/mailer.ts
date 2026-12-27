import nodemailer, { type Transporter } from "nodemailer"
import type SMTPTransport from "nodemailer/lib/smtp-transport"

export type Mail = { to: string; subject: string; text: string; html?: string }

export interface Mailer {
  send(mail: Mail): Promise<void>
}

/** Sin SMTP: el correo se escribe en el log (para poder probar los enlaces). */
export class LogMailer implements Mailer {
  readonly sent: Mail[] = []
  constructor(private readonly log: (message: string) => void = console.log) {}
  async send(mail: Mail) {
    this.sent.push(mail)
    this.log(`[correo] Para: ${mail.to} · ${mail.subject}\n${mail.text}`)
  }
}

/**
 * Envío por SMTP con `SMTP_URL` (nodemailer): `smtps://usuario:clave@host:465` o
 * `smtp://usuario:clave@host:587` (STARTTLS). Un @ en el usuario va como %40. Con topes de tiempo cortos:
 * un SMTP caído no deja colgada la petición que manda el correo.
 */
export class SmtpMailer implements Mailer {
  private readonly transport: Transporter
  constructor(
    url: string,
    private readonly from: string,
  ) {
    // `url` lo desarma nodemailer (host, puerto, usuario, TLS); los topes van al lado.
    this.transport = nodemailer.createTransport({
      url,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    } as SMTPTransport.Options)
  }
  async send(mail: Mail) {
    await this.transport.sendMail({ from: this.from, ...mail })
  }
  /** Prueba la conexión y el usuario sin mandar nada. */
  async verify() {
    await this.transport.verify()
  }
}

/**
 * Acepta la clave tal cual la entrega el proveedor: ZeptoMail da claves con `/`, `+` y `=`, que dentro
 * de una URL la rompen si no van como %2F, %2B y %3D. La clave va desde el primer `:` del usuario
 * hasta el último `@` (el servidor no lleva @), así que no hace falta convertirla a mano. Si ya viene
 * convertida, se respeta. Lo que no tiene esa forma se deja igual y lo revisa `checkMailEnv`.
 */
export function normalizeSmtpUrl(raw: string): string {
  const m = /^(smtps?):\/\/([^:/@\s]+):(.+)@([^@/:\s]+)(?::(\d+))?\/?$/.exec(raw.trim())
  if (!m) return raw.trim()
  const [, scheme = "", user = "", pass = "", host = "", port] = m
  let plain = pass
  if (pass.includes("%")) {
    try {
      plain = decodeURIComponent(pass)
    } catch {
      plain = pass
    }
  }
  return `${scheme}://${user}:${encodeURIComponent(plain)}@${host}${port ? `:${port}` : ""}`
}

/** Revisa `SMTP_URL` y `MAIL_FROM` al arrancar: un error de tipeo se ve en el log de inicio, no en el primer correo. */
export function checkMailEnv(env: NodeJS.ProcessEnv): string | null {
  const url = env.SMTP_URL?.trim() && normalizeSmtpUrl(env.SMTP_URL)
  if (url) {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return "SMTP_URL no es una URL válida. Formato: smtps://usuario:clave@host:465 (un @ del usuario va como %40; la clave puede ir tal cual)."
    }
    if (u.protocol !== "smtp:" && u.protocol !== "smtps:")
      return `SMTP_URL empieza con smtps:// (puerto 465) o smtp:// (587), no con ${u.protocol}//.`
    if (!u.hostname) return "Falta el servidor en SMTP_URL."
  }
  const from = env.MAIL_FROM?.trim()
  if (from && !/^[^<>]*<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>$|^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(from))
    return 'MAIL_FROM debe ser un correo, con o sin nombre: "Rutina Club <no-reply@rutinaclub.com>".'
  return null
}

export function mailerFromEnv(log: (message: string) => void, env: NodeJS.ProcessEnv = process.env): Mailer {
  const problem = checkMailEnv(env)
  if (problem) throw new Error(problem)
  const url = env.SMTP_URL?.trim() && normalizeSmtpUrl(env.SMTP_URL)
  if (url) {
    const mailer = new SmtpMailer(url, env.MAIL_FROM?.trim() || "Rutina Club <no-reply@rutinaclub.com>")
    // Sin bloquear el arranque: si el SMTP no responde o rechaza el usuario, el log lo dice de entrada.
    mailer.verify().then(
      () => log(`Correo: SMTP listo (${new URL(url).hostname}).`),
      (err: Error) => log(`Correo: el SMTP no responde o rechazó el acceso: ${err.message}`),
    )
    return mailer
  }
  if (env.NODE_ENV === "production")
    log(
      "Correo: falta SMTP_URL. Los correos de verificación, contraseña e invitación NO salen (solo el asunto queda en el log).",
    )
  return new LogMailer(log)
}
