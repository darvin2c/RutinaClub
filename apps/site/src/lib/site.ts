// Datos del sitio que se repiten: enlaces, acciones, funciones y preguntas. Cámbialos aquí y cambian en todas las páginas.

import ejerciciosSeed from "../../../../packages/db/seed/data/exercises.json"
// El catálogo real, el mismo que carga el seed de @easygym/db: las cifras se cuentan en cada build.
import alimentosSeed from "../../../../packages/db/seed/data/foods.json"

/** El panel web: solo para organizaciones (reportes y equipo). */
export const PANEL = "https://app.rutinaclub.com"
export const CORREO = "hola@rutinaclub.com"
export const MAILTO = `mailto:${CORREO}`

/** Quién está detrás de Rutina Club (la misma empresa que odentIA). */
export const EMPRESA = {
  razonSocial: "SALLCA GROUP E.I.R.L.",
  ruc: "20603338741",
  domicilio: "Av. General Andrés de Santa Cruz 176, Urb. Fundo Oyague, Jesús María, Lima, Perú",
}

/** Número de WhatsApp, solo dígitos con código de país (ej. 51999999999). Vacío: se usa el correo. */
export const WHATSAPP = ""

/**
 * Enlace de la app en Google Play. Vacío mientras la app está en acceso anticipado: las acciones principales
 * llevan a /contacto, donde se pide el enlace de descarga. Con el enlace puesto, las acciones van directo a Play.
 */
export const PLAY = ""

/** La acción principal del sitio: probar la app. */
export const PROBAR = PLAY || "/contacto"
export const PROBAR_TEXTO = PLAY ? "Descarga la app" : "Pruébala gratis"

/** Un enlace para escribirnos con el mensaje ya escrito: WhatsApp si hay número, si no un correo. */
export function escribir(asunto: string, mensaje: string) {
  return WHATSAPP
    ? `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(mensaje)}`
    : `${MAILTO}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(mensaje)}`
}
export const CANAL = WHATSAPP ? "WhatsApp" : "correo"
export const DEMO = escribir("Demo de Rutina Club", "Hola, quiero ver una demo de Rutina Club para mi gym.")

export const funciones = [
  {
    href: "/funciones/crear-con-ia",
    nombre: "Crear con IA",
    linea: "Rutinas y dietas pedidas como a un colega",
    grupo: "pro",
  },
  { href: "/funciones/ajustes", nombre: "Ajustes y pedidos", linea: "La IA vigila y te propone cambios", grupo: "pro" },
  { href: "/funciones/mensajes", nombre: "Mensajes", linea: "Respuesta sugerida, la envías tú", grupo: "pro" },
  { href: "/funciones/tu-marca", nombre: "Tu marca", linea: "Tu nombre y tu color en la app", grupo: "pro" },
  {
    href: "/funciones/app-del-cliente",
    nombre: "App del cliente",
    linea: "Hoy, sesión guiada y pedir un cambio",
    grupo: "cliente",
  },
  {
    href: "/funciones/nutricion",
    nombre: "Nutrición",
    linea: "Dieta y foto del plato con tabla peruana",
    grupo: "cliente",
  },
  { href: "/funciones/panel", nombre: "Panel del gym", linea: "Reportes y equipo, en la web", grupo: "cliente" },
] as const

/** Las páginas por tipo de usuario. */
export const audiencias = [
  { href: "/entrenadores", nombre: "Entrenadores y nutricionistas" },
  { href: "/gimnasios", nombre: "Gimnasios" },
  { href: "/entrena-por-tu-cuenta", nombre: "Entrena por tu cuenta" },
  { href: "/profesionales", nombre: "Catálogo de profesionales" },
] as const

/** Números del catálogo real que usa la IA, contados del seed (nunca a mano). */
export const CATALOGO = { ejercicios: ejerciciosSeed.length, alimentos: alimentosSeed.length } as const

/** Cambia {{ejercicios}} y {{alimentos}} por las cifras del catálogo (texto de las guías en llms-full.txt). */
export const conCifras = (texto: string) =>
  texto.replace(/\{\{(ejercicios|alimentos)\}\}/g, (_, k: keyof typeof CATALOGO) => String(CATALOGO[k]))

/** La entidad, igual en todo el sitio: JSON-LD, llms.txt, pie y metadatos. */
export const SITIO = {
  nombre: "Rutina Club",
  url: "https://rutinaclub.com",
  lema: "Tu asistente con IA. Tú apruebas.",
  descripcion: `Rutina Club es una app Android con IA para entrenadores, nutricionistas y gimnasios: le pides la rutina o la dieta con contexto, la IA arma el borrador con ${CATALOGO.ejercicios} ejercicios y las Tablas Peruanas de Alimentos, y tú la apruebas antes de que llegue a tu cliente.`,
  categoria: "App con IA para entrenadores personales, nutricionistas y gimnasios",
  plataformas:
    "Android (la app, para profesionales y clientes) y navegador web (panel de reportes y equipo para organizaciones)",
  idioma: "es",
  pais: "PE",
} as const

export type Pregunta = { q: string; a: string }
export type Grupo = { id: string; titulo: string; preguntas: Pregunta[] }

const DESCARGA = PLAY
  ? "Está en Google Play para Android. Búscala como Rutina Club o entra desde rutinaclub.com."
  : `La app está en acceso anticipado para Android. Escríbenos por ${CANAL} a ${CORREO} y te mandamos el enlace de descarga.`

/** Todas las preguntas frecuentes. /preguntas muestra todas; las demás páginas toman las suyas por su texto. */
export const PREGUNTAS: Grupo[] = [
  {
    id: "empezar",
    titulo: "Empezar",
    preguntas: [
      {
        q: "¿Qué es Rutina Club?",
        a: "Una app Android con IA para entrenadores, nutricionistas y gimnasios. Le pides a la IA la rutina o la dieta como se lo pedirías a un colega, ella arma el borrador con un catálogo real, tú lo revisas y lo apruebas, y tu cliente lo cumple en la app.",
      },
      {
        q: "¿Cómo descargo la app?",
        a: DESCARGA,
      },
      {
        q: "¿Funciona en iPhone?",
        a: "Por ahora no: la app es para teléfonos Android. El panel web de las organizaciones funciona en cualquier navegador.",
      },
      {
        q: "¿Necesito saber de tecnología?",
        a: "No. Le escribes o le dictas a la IA lo que sabes de tu cliente, en tus palabras, y ella arma el resto. Tus clientes entran con un enlace que les mandas por WhatsApp.",
      },
    ],
  },
  {
    id: "ia",
    titulo: "La IA",
    preguntas: [
      {
        q: "¿La IA le manda planes a mis clientes sin que yo los vea?",
        a: "No. Todo lo que arma la IA queda como borrador hasta que tú lo apruebas: rutinas, dietas, ajustes y respuestas. Mientras tanto tu cliente no ve nada de la IA; solo ve que lo estás revisando.",
      },
      {
        q: "¿De dónde saca los ejercicios y los alimentos?",
        a: `Del catálogo real de la app: ${CATALOGO.ejercicios} ejercicios con su técnica y ${CATALOGO.alimentos} alimentos de las Tablas Peruanas de Composición de Alimentos del INS/CENAN. La IA elige de ahí; no inventa ejercicios ni alimentos, y las calorías salen de la tabla.`,
      },
      {
        q: "¿Qué le tengo que decir a la IA?",
        a: "Lo que sabes, como lo dirías en voz alta: «Lucía, 4 días, quiere bajar grasa, le duele la rodilla derecha, entrena en casa con mancuernas». La IA suma la ficha, el historial y los check-ins de tu cliente, te muestra qué datos va a usar y te pregunta lo que falta.",
      },
      {
        q: "¿Puedo cambiar lo que arma la IA?",
        a: "Sí, de dos formas. Conversando: «cambia la sentadilla por prensa», «baja a 1800 kcal», «sin lácteos». O tocando la fila: cambias el ejercicio, las series o el alimento. Cada cambio se puede deshacer.",
      },
      {
        q: "¿Qué hace la IA cuando no le pido nada?",
        a: "Vigila a tus clientes: series que no se completan, pesos estancados, comidas fuera del plan, check-ins con cambios o mensajes de dolor. Con eso prepara una propuesta de ajuste con su motivo en una línea, y la deja en «Por aprobar» para que tú decidas.",
      },
      {
        q: "¿La IA da consejos médicos?",
        a: "No. No diagnostica ni indica tratamientos. Si un cliente escribe que le duele algo, la IA te avisa, propone algo prudente y su respuesta sugerida no diagnostica. Tú decides qué se envía.",
      },
    ],
  },
  {
    id: "clientes",
    titulo: "Tus clientes",
    preguntas: [
      {
        q: "¿Cómo entran mis clientes a la app?",
        a: "Con un enlace que les mandas por WhatsApp desde la app. Al aceptar, responden unas preguntas cortas (objetivo, nivel, lesiones, equipo, días y tiempo) y con eso queda su ficha, que es el contexto de la IA.",
      },
      {
        q: "¿Mi cliente puede pedir un cambio?",
        a: "Sí. Desde la app pide, por ejemplo, «hoy no tengo barra» o «me duele el hombro». La IA prepara la alternativa con el equipo que tiene, y tú la apruebas. Mientras tanto tu cliente ve que lo estás revisando.",
      },
      {
        q: "¿Cómo funciona la foto del plato?",
        a: "Tu cliente toma una foto, la app le propone el plato y la porción, y él confirma o corrige. Recién entonces se registra la comida con sus calorías, proteína, carbohidratos y grasas, sacados de la tabla.",
      },
      {
        q: "¿Qué pasa si mi cliente entrena en dos lugares?",
        a: "Usa la misma app para los dos. Arriba elige el espacio, cada uno con su nombre y su color, y ninguno ve los datos del otro.",
      },
    ],
  },
  {
    id: "por-tu-cuenta",
    titulo: "Entrenar por tu cuenta",
    preguntas: [
      {
        q: "¿Puedo usar Rutina Club sin entrenador?",
        a: "Sí. Eliges «Quiero entrenar por mi cuenta», respondes un cuestionario guiado con un filtro de salud, y la IA te arma la rutina y la dieta y las va ajustando, con límites más prudentes que con un profesional.",
      },
      {
        q: "¿Qué límites tiene la IA si entreno solo?",
        a: "Progresiones prudentes, un mínimo de calorías que no baja y nada médico. Si aparece una señal de riesgo (dolor, una condición médica, embarazo o una pérdida de peso muy rápida), no ajusta sola y te recomienda ver a un profesional.",
      },
      {
        q: "¿Puedo pasar a trabajar con un profesional después?",
        a: "Sí. Desde la app eliges un entrenador o nutricionista del catálogo y le envías tu ficha. Si acepta, pasas a ser su cliente y tu historial y tu progreso van contigo.",
      },
    ],
  },
  {
    id: "catalogo",
    titulo: "Catálogo de profesionales",
    preguntas: [
      {
        q: "¿Cómo aparezco en el catálogo de profesionales?",
        a: "Los entrenadores y nutricionistas de Rutina Club, independientes o de un gym, eligen si aparecen. Tu perfil muestra tu especialidad, tu modalidad y tu zona, tus estrellas y lo que logran tus clientes.",
      },
      {
        q: "¿El catálogo cobra comisión?",
        a: "No. La tarifa la acuerdan tú y tu cliente entre ustedes, y la app no muestra precios. Cada cliente nuevo es un usuario más de tu cuenta, como cualquier otro.",
      },
      {
        q: "¿Cómo se ordena el catálogo?",
        a: "Por puntuación, por el cumplimiento real de tus clientes, por tu tiempo de respuesta y por cercanía. No se paga para salir arriba.",
      },
      {
        q: "¿Quién puede dejar una reseña?",
        a: "Solo quien fue tu cliente al menos dos semanas. Deja estrellas y un comentario, tú puedes responder, y las reseñas falsas u ofensivas se moderan.",
      },
    ],
  },
  {
    id: "gimnasios",
    titulo: "Gimnasios y equipos",
    preguntas: [
      {
        q: "¿Para qué sirve el panel web?",
        a: "Es solo para organizaciones: ahí ves los reportes (usuarios activos, cumplimiento, las propuestas de la IA que revisa tu equipo y cómo le va a cada profesional), manejas tu equipo y pones tu marca. Las rutinas y las dietas se crean en la app, con la IA.",
      },
      {
        q: "¿Cada entrenador ve a todos los clientes?",
        a: "No. El dueño y los administradores ven a todos; cada entrenador y nutricionista ve solo a los clientes que tiene asignados.",
      },
      {
        q: "¿Qué pasa con los datos si un cliente se va?",
        a: "Lo marcas como inactivo. Su historial de entrenamientos, comidas, medidas y check-ins se queda en tu cuenta, y deja de contar como usuario.",
      },
    ],
  },
  {
    id: "planes",
    titulo: "Planes",
    preguntas: [
      {
        q: "¿Cómo se cobra Rutina Club?",
        a: "Por usuario de la app. Paga el dueño de la cuenta: el gym por los usuarios de su gym y el entrenador independiente por los suyos. La única excepción es quien entrena por su cuenta, que paga su propio cupo.",
      },
      {
        q: "¿Cobran a mis clientes?",
        a: "No. Tu cliente no le paga nada a Rutina Club; el cobro de tus servicios lo sigues manejando tú.",
      },
      {
        q: "¿Hay prueba gratis?",
        a: "Sí. Tu primera prueba es gratis: creas tu espacio, invitas a tus clientes y pruebas la IA con ellos antes de pagar.",
      },
      {
        q: "¿Cuánto cuesta?",
        a: `Depende de cuántos usuarios tiene tu cuenta. Escríbenos a ${CORREO} y te contamos los planes vigentes para tu caso.`,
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
