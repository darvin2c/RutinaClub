import { brandPalette } from "@easygym/shared"
import type { Mail } from "../mailer"

/**
 * Marca con la que sale un correo: la de la organización cuando aplica, si no la de Rutina Club
 * (`platform`), que va con la franja naranja y el logo de la plataforma.
 */
export type MailBrand = { name: string; color: string; logoUrl: string | null; platform?: boolean }

/**
 * Colores de la marca de la plataforma (docs/MARCA.md). Copiados de packages/brand/tokens/tokens.json para
 * no sumar el paquete a la imagen de la API; test/mail-brand.test.ts revisa que sigan iguales.
 */
export const RC = {
  naranja: "#FF5A1F",
  naranjaTexto: "#C2410C",
  grafito: "#1D2026",
  sobreNaranja: "#FFFFFF",
  fondo: "#F3F4F6",
  superficie: "#FFFFFF",
  borde: "#DADDE3",
  textoSuave: "#5B616E",
} as const

/** El logo sobre naranja, servido por el panel (apps/web/public/marca). Mide 1200 × 173 px. */
export const RC_LOGO_PATH = "/marca/logo-horizontal-sobre-naranja-1200.png"

/** La marca de Rutina Club para un correo, con el logo servido desde el panel (`webOrigin`). */
export function rutinaClubBrand(webOrigin?: string | null): MailBrand {
  const origin = webOrigin?.replace(/\/$/, "")
  return { name: "Rutina Club", color: RC.naranja, logoUrl: origin ? `${origin}${RC_LOGO_PATH}` : null, platform: true }
}

/** Rutina Club sin logo (solo el nombre). Para el logo, `rutinaClubBrand(webOrigin)`. */
export const RUTINA_CLUB_BRAND: MailBrand = rutinaClubBrand(null)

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

const FONT = "Figtree,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

/**
 * Correo transaccional corto: texto plano y HTML. Los de Rutina Club van con la franja naranja, el logo y
 * el botón naranja con letra blanca en negrita (3,1:1, decisión del dueño). Los de un gym, con su logo y su color.
 */
export function brandedMail(p: Parts): Mail {
  const platform = p.brand.platform === true
  const palette = brandPalette(p.brand.color).light
  const accent = platform
    ? { button: RC.naranja, buttonInk: RC.sobreNaranja, link: RC.naranjaTexto }
    : { button: palette.fill, buttonInk: palette.fillForeground, link: palette.primary }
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
  const name = escapeHtml(p.brand.name)
  const header = platform
    ? `<tr><td style="background:${RC.naranja};padding:22px 28px">${
        p.brand.logoUrl
          ? `<img src="${escapeHtml(p.brand.logoUrl)}" alt="${name}" width="180" height="26" style="display:block;width:180px;height:26px;border:0;color:${RC.sobreNaranja};font-family:${FONT};font-size:20px;line-height:26px;font-weight:800">`
          : `<div style="font-size:22px;line-height:26px;font-weight:800;letter-spacing:-0.02em;color:${RC.sobreNaranja}">${name}</div>`
      }</td></tr>`
    : `<tr><td style="padding:28px 28px 0">${
        p.brand.logoUrl
          ? `<img src="${escapeHtml(p.brand.logoUrl)}" alt="${name}" height="40" style="display:block;height:40px;max-width:200px;object-fit:contain;border:0;color:${palette.primary};font-family:${FONT};font-size:20px;line-height:26px;font-weight:800">`
          : `<div style="font-size:20px;line-height:26px;font-weight:800;color:${palette.primary}">${name}</div>`
      }</td></tr>`
  const signature = platform
    ? `Rutina Club · <a href="https://rutinaclub.com" style="color:${RC.textoSuave}">rutinaclub.com</a>`
    : `${name} · con Rutina Club`
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(p.subject)}</title></head>
<body style="margin:0;padding:0;background:${RC.fondo};font-family:${FONT};color:${RC.grafito}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${RC.fondo};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${RC.superficie};border:1px solid ${RC.borde};border-radius:16px;overflow:hidden;border-collapse:separate">
${header}
<tr><td style="padding:28px;font-size:16px;line-height:24px">
<p style="margin:0 0 16px">${escapeHtml(p.greeting)}</p>
${p.paragraphs.map((x) => `<p style="margin:0 0 16px">${escapeHtml(x)}</p>`).join("\n")}
<p style="margin:24px 0"><a href="${escapeHtml(p.button.url)}" style="display:inline-block;background:${accent.button};color:${accent.buttonInk};text-decoration:none;font-weight:700;padding:13px 22px;border-radius:10px">${escapeHtml(p.button.label)}</a></p>
<p style="margin:0 0 8px;font-size:13px;line-height:20px;color:${RC.textoSuave}">Si el botón no funciona, copia este enlace en tu navegador:<br><a href="${escapeHtml(p.button.url)}" style="color:${accent.link};word-break:break-all">${escapeHtml(p.button.url)}</a></p>
<p style="margin:16px 0 0;font-size:13px;line-height:20px;color:${RC.textoSuave}">${escapeHtml(p.footer)}</p>
</td></tr></table>
<p style="font-size:12px;line-height:18px;color:${RC.textoSuave};margin:16px 0 0">${signature}</p>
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
    // `link` es la dirección del panel, que también sirve el logo.
    brand: rutinaClubBrand(o.link),
    greeting: `Hola, ${o.name}:`,
    paragraphs: [
      `El dueño de ${o.orgName} eliminó la organización. Ya no tienes acceso a sus rutinas, dietas, mensajes ni historial.`,
      "Tu cuenta sigue activa: si estás en otras organizaciones, puedes seguir usándolas.",
    ],
    button: { label: "Abrir Rutina Club", url: o.link },
    footer: "Si tienes dudas, escríbele directamente a la organización.",
  })
}
