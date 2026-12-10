// llms.txt: el resumen del sitio para asistentes y modelos de lenguaje (https://llmstxt.org).

import { getCollection } from "astro:content"
import type { APIRoute } from "astro"
import { CORREO, funciones, SITIO } from "../lib/site"

export const GET: APIRoute = async () => {
  const guias = await getCollection("guias")
  const u = (p: string) => new URL(p, SITIO.url).href
  const texto = `# ${SITIO.nombre}

> ${SITIO.descripcion}

- Para quién: gimnasios (con dueño, administradores, entrenadores y nutricionistas) y entrenadores personales independientes.
- Plataformas: ${SITIO.plataformas}. No hay app para iPhone por ahora.
- Calorías y macros: de las Tablas Peruanas de Composición de Alimentos del INS/CENAN, nunca de un modelo de IA.
- Precio: se acuerda con cada gym según sus clientes activos del mes. No hay precios publicados.
- Contacto y demo: ${CORREO}
- Crear cuenta: https://app.rutinaclub.com/crear-cuenta

## Páginas

- [Inicio](${u("/")}): qué es Rutina Club y para quién.
- [Software para gimnasios](${u("/gimnasios")}): equipo, roles y seguimiento para un gym.
- [App para entrenadores personales](${u("/entrenadores")}): la app con la marca del entrenador.
- [Funciones](${u("/funciones")}): resumen de todo lo que hace el panel y la app.
- [Planes](${u("/planes")}): cómo se cobra, sin montos.
- [Preguntas frecuentes](${u("/preguntas")}): respuestas cortas.
- [Contacto](${u("/contacto")}): correo para demos y dudas.

## Funciones

${funciones.map((f) => `- [${f.nombre}](${u(f.href)}): ${f.linea}.`).join("\n")}

## Guías

${guias.map((g) => `- [${g.data.titulo}](${u(`/guias/${g.id}`)}): ${g.data.resumen}`).join("\n")}

## Opcional

- [Texto completo para modelos de lenguaje](${u("/llms-full.txt")}): preguntas frecuentes y guías completas.
- [Créditos](${u("/creditos")})
`
  return new Response(texto, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
