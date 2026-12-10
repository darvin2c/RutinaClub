// Datos estructurados (JSON-LD). Todo sale de SITIO y de las preguntas de site.ts: una sola versión de la entidad.
import { CORREO, type Pregunta, SITIO } from "./site"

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
    "Rutinas con días, series, repeticiones, descanso y notas",
    "Sesión guiada serie por serie con el peso anterior y récords",
    "Dietas con metas de calorías y macros",
    "Foto del plato con calorías de las Tablas Peruanas del INS/CENAN",
    "Check-ins con peso, medidas y fotos",
    "Chat con el equipo y avisos al teléfono",
    "App con el nombre, el logo y el color de cada gym",
    "Roles de dueño, administrador, entrenador y nutricionista",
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
