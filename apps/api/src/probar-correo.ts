/**
 * Prueba el correo con la configuración real, sin tocar la base:
 *   docker compose --env-file infra/prod/.env -f compose.prod.yaml exec api node dist/probar-correo.js tu@correo.com
 *   (en desarrollo: pnpm --filter @easygym/api exec tsx src/probar-correo.ts tu@correo.com)
 * Revisa SMTP_URL y MAIL_FROM, se conecta al SMTP y manda los tres correos de la cuenta con enlaces de
 * ejemplo (no sirven: solo son para ver cómo llegan, y si caen en spam).
 */
import { loadRootEnv } from "@easygym/db"
import { configFromEnv } from "./config"
import { redactor } from "./lib/redact"
import { invitationMail, resetPasswordMail, rutinaClubBrand, verifyEmailMail } from "./mail/templates"
import { checkMailEnv, normalizeSmtpUrl, SmtpMailer } from "./mailer"

loadRootEnv()
const redact = redactor(process.env, { production: false })
const say = (m: string) => console.log(redact(m))
const to = process.argv[2]
if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
  say("Uso: node dist/probar-correo.js tu@correo.com")
  process.exit(2)
}
const problem = checkMailEnv(process.env)
if (problem) {
  say(`✗ ${problem}`)
  process.exit(1)
}
const url = process.env.SMTP_URL?.trim() && normalizeSmtpUrl(process.env.SMTP_URL)
if (!url) {
  say("✗ Falta SMTP_URL en el .env. Formato: smtps://usuario:clave@host:465 (docs/CORREO.md).")
  process.exit(1)
}
const config = configFromEnv()
const from = process.env.MAIL_FROM?.trim() || "Rutina Club <no-reply@rutinaclub.com>"
const mailer = new SmtpMailer(url, from)
try {
  await mailer.verify()
  say(`✓ SMTP listo: ${new URL(url).hostname}, remitente ${from}`)
} catch (err) {
  say(`✗ El SMTP no responde o rechazó el usuario: ${(err as Error).message}`)
  process.exit(1)
}
const brand = rutinaClubBrand(config.webOrigin)
const sample = `${config.webOrigin}/ejemplo`
const mails = [
  verifyEmailMail({ to, name: "Prueba", brand, link: `${sample}?token=ejemplo` }),
  resetPasswordMail({ to, name: "Prueba", brand, link: `${sample}?token=ejemplo` }),
  invitationMail({
    to,
    brand,
    inviterName: "Rutina Club",
    orgName: "tu gimnasio",
    roleName: "cliente",
    link: sample,
    days: 5,
  }),
]
for (const m of mails) {
  try {
    await mailer.send(m)
    say(`✓ Enviado: «${m.subject}»`)
  } catch (err) {
    say(`✗ «${m.subject}» no salió: ${(err as Error).message}`)
    process.exit(1)
  }
}
say(`Listo. Revisa ${to} (y la carpeta de spam: si caen ahí, faltan SPF o DKIM, docs/CORREO.md).`)
process.exit(0)
