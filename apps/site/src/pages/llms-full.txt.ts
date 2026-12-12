// llms-full.txt: lo mismo que llms.txt, más todas las preguntas frecuentes y las guías completas.

import { getCollection } from "astro:content"
import type { APIRoute } from "astro"
import { aplicacion } from "../lib/schema"
import { CORREO, conCifras, PREGUNTAS, SITIO } from "../lib/site"

export const GET: APIRoute = async () => {
  const guias = await getCollection("guias")
  const texto = `# ${SITIO.nombre}

> ${SITIO.descripcion}

Sitio: ${SITIO.url}
Contacto: ${CORREO}
Plataformas: ${SITIO.plataformas}

## Qué hace

${aplicacion.featureList.map((f) => `- ${f}`).join("\n")}

## Preguntas frecuentes

${PREGUNTAS.map((g) => `### ${g.titulo}\n\n${g.preguntas.map((p) => `**${p.q}**\n${p.a}`).join("\n\n")}`).join("\n\n")}

${guias
  .map(
    (g) => `## Guía: ${g.data.titulo}

URL: ${new URL(`/guias/${g.id}`, SITIO.url).href}

${g.data.resumen}

${conCifras(g.body ?? "")
  .replace(/^## /gm, "### ")
  .trim()}`,
  )
  .join("\n\n")}
`
  return new Response(texto, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
