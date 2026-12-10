import { brandPalette } from "@easygym/shared"
import type { Mail } from "../mailer"

/** Marca con la que sale un correo: la de la organización cuando aplica, si no la de Rutina Club. */
export type MailBrand = { name: string; color: string; logoUrl: string | null }

export const RUTINA_CLUB_BRAND: MailBrand = { name: "Rutina Club", color: "#2563eb", logoUrl: null }

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

type Parts = {
  to: string
  subject: string
  brand: MailBrand
  greeting: string
  paragraphs: string[]
  button: { label: string; url: string }
  footer: string
}

/** Correo transaccional corto: texto plano y HTML con el color de la marca en el botón. */
export function brandedMail(p: Parts): Mail {
  const palette = brandPalette(p.brand.color).light
  const text = [
    p.greeting,
    "",
    ...p.paragraphs.flatMap((x) => [x, ""]),
    `${p.button.label}: ${p.button.url}`,
    "",
    p.footer,
    "",
    `— ${p.brand.name}`,
  ].join("\n")
  const header = p.brand.logoUrl
    ? `<img src="${escapeHtml(p.brand.logoUrl)}" alt="${escapeHtml(p.brand.name)}" height="40" style="display:block;height:40px;max-width:200px;object-fit:contain">`
    : `<div style="font-size:18px;font-weight:600;color:${palette.primary}">${escapeHtml(p.brand.name)}</div>`
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(p.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;padding:28px">
<tr><td style="padding-bottom:20px">${header}</td></tr>
<tr><td style="font-size:16px;line-height:24px">
<p style="margin:0 0 16px">${escapeHtml(p.greeting)}</p>
${p.paragraphs.map((x) => `<p style="margin:0 0 16px">${escapeHtml(x)}</p>`).join("\n")}
<p style="margin:24px 0"><a href="${escapeHtml(p.button.url)}" style="display:inline-block;background:${palette.fill};color:${palette.fillForeground};text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${escapeHtml(p.button.label)}</a></p>
<p style="margin:0 0 8px;font-size:13px;line-height:20px;color:#52525b">Si el botón no funciona, copia este enlace en tu navegador:<br><a href="${escapeHtml(p.button.url)}" style="color:${palette.primary};word-break:break-all">${escapeHtml(p.button.url)}</a></p>
<p style="margin:16px 0 0;font-size:13px;line-height:20px;color:#52525b">${escapeHtml(p.footer)}</p>
</td></tr></table>
<p style="font-size:12px;color:#71717a;margin:16px 0 0">${escapeHtml(p.brand.name)}${p.brand.name === RUTINA_CLUB_BRAND.name ? "" : " · con Rutina Club"}</p>
</td></tr></table></body></html>`
  return { to: p.to, subject: p.subject, text, html }
}

export function invitationMail(o: {
  to: string
  brand: MailBrand
  inviterName: string
  orgName: string
  roleName: string
  link: string
  days: number
}): Mail {
  return brandedMail({
    to: o.to,
    subject: `${o.inviterName} te invita a ${o.orgName}`,
    brand: o.brand,
    greeting: "Hola:",
    paragraphs: [`${o.inviterName} te invita a unirte a ${o.orgName} como ${o.roleName}.`],
    button: { label: "Aceptar invitación", url: o.link },
    footer: `La invitación vence en ${o.days} días. Si no la esperabas, ignora este correo.`,
  })
}

export function resetPasswordMail(o: { to: string; name: string; brand: MailBrand; link: string }): Mail {
  return brandedMail({
    to: o.to,
    subject: "Restablece tu contraseña",
    brand: o.brand,
    greeting: `Hola, ${o.name}:`,
    paragraphs: ["Pediste cambiar tu contraseña. Usa este enlace para elegir una nueva."],
    button: { label: "Elegir nueva contraseña", url: o.link },
    footer: "El enlace vence en 1 hora. Si no lo pediste, ignora este correo: tu contraseña no cambia.",
  })
}

export function verifyEmailMail(o: { to: string; name: string; brand: MailBrand; link: string }): Mail {
  return brandedMail({
    to: o.to,
    subject: "Confirma tu correo",
    brand: o.brand,
    greeting: `Hola, ${o.name}:`,
    paragraphs: ["Confirma que este es tu correo para proteger tu cuenta y recibir avisos importantes."],
    button: { label: "Confirmar correo", url: o.link },
    footer: "El enlace vence en 24 horas. Si no creaste una cuenta, ignora este correo.",
  })
}

/** Aviso a clientes y equipo cuando el dueño elimina la organización. Sale con la marca de Rutina Club. */
export function orgDeletedMail(o: { to: string; name: string; orgName: string; link: string }): Mail {
  return brandedMail({
    to: o.to,
    subject: `${o.orgName} ya no está en Rutina Club`,
    brand: RUTINA_CLUB_BRAND,
    greeting: `Hola, ${o.name}:`,
    paragraphs: [
      `El dueño de ${o.orgName} eliminó la organización. Ya no tienes acceso a sus rutinas, dietas, mensajes ni historial.`,
      "Tu cuenta sigue activa: si estás en otras organizaciones, puedes seguir usándolas.",
    ],
    button: { label: "Abrir Rutina Club", url: o.link },
    footer: "Si tienes dudas, escríbele directamente a la organización.",
  })
}
