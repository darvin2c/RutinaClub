// Datos estructurados (JSON-LD). Todo sale de SITIO y de las preguntas de site.ts: una sola versión de la entidad.
import { CATALOGO, CORREO, type Pregunta, SITIO } from "./site"

const ORG_ID = `${SITIO.url}/#organizacion`
const APP_ID = `${SITIO.url}/#app`

export const organizacion = {
  "@type": "Organization",
  "@id": ORG_ID,
  name: SITIO.nombre,
  url: SITIO.url,
  logo: `${SITIO.url}/icon-512.png`,
  email: CORREO,
  description: SITIO.descripcion,
  slogan: SITIO.lema,
}

export const sitioWeb = {
  "@type": "WebSite",
  "@id": `${SITIO.url}/#web`,
  name: SITIO.nombre,
  url: SITIO.url,
  inLanguage: SITIO.idioma,
  publisher: { "@id": ORG_ID },
}

export const aplicacion = {
  "@type": "SoftwareApplication",
  "@id": APP_ID,
  name: SITIO.nombre,
  url: SITIO.url,
  description: SITIO.descripcion,
  applicationCategory: "BusinessApplication",
  applicationSubCategory: SITIO.categoria,
  operatingSystem: "Android, Web",
  inLanguage: SITIO.idioma,
  publisher: { "@id": ORG_ID },
  featureList: [
    "Crear rutinas y dietas pidiéndoselas a la IA con contexto, escrito o dictado",
    `Borrador de la IA con el catálogo real: ${CATALOGO.ejercicios} ejercicios y ${CATALOGO.alimentos} alimentos de las Tablas Peruanas (INS/CENAN)`,
    "Editar el borrador conversando o tocando cada fila, con deshacer",
    "Aprobación del profesional antes de que el plan llegue al cliente",
    "Propuestas de ajuste automáticas con su motivo: series sin completar, pesos estancados, comidas fuera del plan, dolor",
    "Pedidos de cambio del cliente con la alternativa preparada por la IA",
    "Respuesta sugerida por la IA en los mensajes, que envía el profesional",
    "Sesión guiada, dieta del día y foto del plato con calorías de tabla",
    "Usuario directo: la IA como entrenador y nutricionista, con límites prudentes y filtro de salud",
    "Catálogo de profesionales con estrellas y reseñas verificadas, sin comisión",
    "Panel web de reportes y equipo para organizaciones",
    "Cada espacio con su nombre y su color",
  ],
}

export const faq = (lista: Pregunta[]) => ({
  "@type": "FAQPage",
  mainEntity: lista.map((p) => ({
    "@type": "Question",
    name: p.q,
    acceptedAnswer: { "@type": "Answer", text: p.a },
  })),
})

export type Miga = { nombre: string; href: string }

export const migas = (lista: Miga[]) => ({
  "@type": "BreadcrumbList",
  itemListElement: [{ nombre: "Inicio", href: "/" }, ...lista].map((m, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: m.nombre,
    item: new URL(m.href, SITIO.url).href,
  })),
})

export const articulo = (a: {
  titulo: string
  descripcion: string
  path: string
  fecha: string
  actualizado: string
  imagen: string
}) => ({
  "@type": "Article",
  headline: a.titulo,
  description: a.descripcion,
  url: new URL(a.path, SITIO.url).href,
  mainEntityOfPage: new URL(a.path, SITIO.url).href,
  datePublished: a.fecha,
  dateModified: a.actualizado,
  inLanguage: SITIO.idioma,
  image: new URL(a.imagen, SITIO.url).href,
  author: { "@id": ORG_ID },
  publisher: { "@id": ORG_ID },
})
