// Datos del sitio que se repiten: enlaces, acciones y funciones. Cámbialos aquí y cambian en todas las páginas.
export const APP = "https://app.rutinaclub.com"
export const CREAR = "https://app.rutinaclub.com/crear-cuenta"
export const CORREO = "hola@rutinaclub.com"
export const MAILTO = `mailto:${CORREO}`

/** Número de WhatsApp para pedir una demo, solo dígitos con código de país (ej. 51999999999). Vacío: se usa el correo. */
export const WHATSAPP = ""

const MENSAJE_DEMO = "Hola, quiero ver una demo de Rutina Club para mi gym."
/** Enlace de "Pide una demo": WhatsApp si hay número, si no un correo con el asunto ya escrito. */
export const DEMO = WHATSAPP
  ? `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(MENSAJE_DEMO)}`
  : `${MAILTO}?subject=${encodeURIComponent("Demo de Rutina Club")}&body=${encodeURIComponent(MENSAJE_DEMO)}`
export const DEMO_CANAL = WHATSAPP ? "WhatsApp" : "correo"

export const funciones = [
  { href: "/funciones/rutinas", nombre: "Rutinas", linea: "Sesión guiada, serie por serie" },
  { href: "/funciones/nutricion", nombre: "Nutrición", linea: "Dietas y foto del plato" },
  { href: "/funciones/progreso", nombre: "Progreso", linea: "Peso, medidas y check-ins" },
  { href: "/funciones/mensajes", nombre: "Mensajes", linea: "Chat y avisos al teléfono" },
  { href: "/funciones/tu-marca", nombre: "Tu marca", linea: "Tu nombre, logo y color" },
  { href: "/funciones/equipo", nombre: "Equipo", linea: "Entrenadores y nutricionistas" },
] as const
