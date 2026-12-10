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

/** La entidad, igual en todo el sitio: JSON-LD, llms.txt, pie y metadatos. */
export const SITIO = {
  nombre: "Rutina Club",
  url: "https://rutinaclub.com",
  lema: "La app de tu gym, con tu marca.",
  descripcion:
    "Rutina Club es un software para gimnasios y entrenadores personales: en el panel web armas rutinas y dietas, y tus clientes las siguen en una app Android con tu nombre, tu logo y tu color.",
  categoria: "Software para gimnasios y entrenadores personales",
  plataformas: "Android (app del cliente) y navegador web (panel)",
  idioma: "es",
  pais: "PE",
} as const

export type Pregunta = { q: string; a: string }
export type Grupo = { id: string; titulo: string; preguntas: Pregunta[] }

/** Todas las preguntas frecuentes. /preguntas muestra todas; las demás páginas toman las suyas por índice. */
export const PREGUNTAS: Grupo[] = [
  {
    id: "empezar",
    titulo: "Empezar",
    preguntas: [
      {
        q: "¿Qué es Rutina Club?",
        a: "Un software para gimnasios y entrenadores personales. Armas rutinas y dietas en un panel web y tus clientes las siguen en una app Android con tu nombre, tu logo y tu color.",
      },
      {
        q: "¿Necesito saber de tecnología?",
        a: "No. Armas todo en el panel web, desde el navegador, y tus clientes entran a la app con un enlace que les mandas.",
      },
      {
        q: "¿Cómo entran mis clientes a la app?",
        a: "Por invitación. Desde el panel envías un enlace al correo de tu cliente; con él crea su cuenta y ya ve tu marca, su rutina y su dieta. La invitación vence en 7 días.",
      },
      {
        q: "¿Puedo ver una demo antes de crear mi cuenta?",
        a: "Sí. Escríbenos a hola@rutinaclub.com y te mostramos el panel y la app con un gym de ejemplo.",
      },
    ],
  },
  {
    id: "app",
    titulo: "La app y el panel",
    preguntas: [
      {
        q: "¿Funciona en iPhone?",
        a: "Por ahora no. La app del cliente es para teléfonos Android. El panel web funciona en cualquier computadora con navegador.",
      },
      {
        q: "¿La app lleva mi marca o la de Rutina Club?",
        a: "La tuya. Tus clientes ven tu nombre, tu logo y tu color de marca, con fondo claro u oscuro, según lo que elijas en el panel.",
      },
      {
        q: "¿Qué pasa si mi cliente entrena en dos lugares?",
        a: "Usa la misma app para los dos. Arriba elige el gym o el entrenador, y cada uno le aparece con su propia marca. Ninguno ve los datos del otro.",
      },
      {
        q: "¿Mis clientes reciben avisos en el teléfono?",
        a: "Sí. Les llegan avisos de mensajes nuevos, de su check-in revisado, de cambios en su rutina o su dieta, y recordatorios de entrenar y de registrar comidas a la hora que ellos elijan.",
      },
    ],
  },
  {
    id: "nutricion",
    titulo: "Nutrición",
    preguntas: [
      {
        q: "¿De dónde salen las calorías?",
        a: "De las Tablas Peruanas de Composición de Alimentos del INS/CENAN. Tu cliente confirma el plato y la porción antes de registrar, y las calorías y los macros salen de la tabla, no de una inteligencia artificial.",
      },
      {
        q: "¿Cómo funciona la foto del plato?",
        a: "Tu cliente toma una foto, la app le propone el plato y la porción, y él confirma o corrige. Recién entonces se registra la comida con sus calorías, proteína, carbohidratos y grasas.",
      },
      {
        q: "¿Puedo agregar mis propios alimentos?",
        a: "Sí. Además de la tabla del INS/CENAN, cada gym o entrenador puede crear sus alimentos y platos con sus porciones caseras.",
      },
    ],
  },
  {
    id: "equipo",
    titulo: "Equipo y datos",
    preguntas: [
      {
        q: "¿Sirve si soy entrenador sin gimnasio?",
        a: "Sí. Creas tu cuenta como entrenador y la app les aparece a tus clientes con tu nombre y tu color.",
      },
      {
        q: "¿Cada entrenador ve a todos los clientes?",
        a: "No. El dueño y los administradores ven a todos; cada entrenador y nutricionista ve solo a los clientes que tiene asignados.",
      },
      {
        q: "¿Qué pasa con los datos si un cliente se va?",
        a: "Lo marcas como inactivo. Su historial de pesos, medidas, fotos, entrenamientos y comidas se queda en tu cuenta, y él lo puede seguir viendo en la app.",
      },
    ],
  },
  {
    id: "planes",
    titulo: "Planes",
    preguntas: [
      {
        q: "¿Cuánto cuesta?",
        a: "El plan lo acordamos contigo, según cuántos clientes y entrenadores tienes. Escríbenos o pide una demo y lo vemos juntos.",
      },
      {
        q: "¿Pago por cada cliente que invito?",
        a: "Pagas por tus clientes activos del mes. Un cliente que marcas como inactivo deja de contar desde el mes siguiente.",
      },
      {
        q: "¿Cobran a mis clientes?",
        a: "No. Rutina Club no le cobra nada a tus clientes; el cobro de tu membresía lo sigues manejando tú.",
      },
    ],
  },
]

/** Busca preguntas por su texto exacto, para reusar la misma respuesta en varias páginas. */
export function preguntas(...textos: string[]): Pregunta[] {
  const todas = PREGUNTAS.flatMap((g) => g.preguntas)
  return textos.map((t) => {
    const hit = todas.find((p) => p.q === t)
    if (!hit) throw new Error(`No existe la pregunta: ${t}`)
    return hit
  })
}
