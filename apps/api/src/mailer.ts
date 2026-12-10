import nodemailer, { type Transporter } from "nodemailer"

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

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter
  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport(url)
  }
  async send(mail: Mail) {
    await this.transport.sendMail({ from: this.from, ...mail })
  }
}

export function mailerFromEnv(log: (message: string) => void): Mailer {
  const url = process.env.SMTP_URL
  if (url) return new SmtpMailer(url, process.env.MAIL_FROM || "Rutina Club <no-reply@rutinaclub.com>")
  return new LogMailer(log)
}
