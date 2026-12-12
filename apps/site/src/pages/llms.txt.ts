// llms.txt: el resumen del sitio para asistentes y modelos de lenguaje (https://llmstxt.org).

import { getCollection } from "astro:content"
import type { APIRoute } from "astro"
import { audiencias, CATALOGO, CORREO, funciones, PANEL, PLAY, SITIO } from "../lib/site"

export const GET: APIRoute = async () => {
  const guias = await getCollection("guias")
  const u = (p: string) => new URL(p, SITIO.url).href
  const texto = `# ${SITIO.nombre}

> ${SITIO.descripcion}

- Qué es: una app Android con IA. El profesional (entrenador personal, nutricionista o dueño de gym) le pide a la IA la rutina, la dieta o el ajuste con contexto, como a un colega; la IA arma un borrador y el profesional lo edita y lo aprueba. El cliente lo cumple en la app.
- Regla de oro: nada de lo que genera la IA llega al cliente sin la aprobación del profesional. La única excepción es el usuario directo, que entrena por su cuenta sin profesional.
- Catálogo real: la IA solo elige entre ${CATALOGO.ejercicios} ejercicios y ${CATALOGO.alimentos} alimentos de las Tablas Peruanas de Composición de Alimentos (INS/CENAN). No inventa ejercicios ni alimentos; las calorías salen de la tabla.
- La IA vigila (series sin completar, pesos estancados, comidas fuera del plan, check-ins, mensajes de dolor) y prepara propuestas de ajuste que esperan la aprobación del profesional. No da consejos médicos.
- Para quién: entrenadores personales y nutricionistas (independientes o de un gym), gimnasios, sus clientes y personas que entrenan por su cuenta con la IA (con límites prudentes y un filtro de salud tipo PAR-Q).
- Catálogo de profesionales: entrenadores y nutricionistas con estrellas y reseñas de clientes verificados (al menos 2 semanas). Sin precios en la app y sin comisión. Abre pronto.
- Plataformas: ${SITIO.plataformas}. No hay app para iPhone por ahora.
- Panel web (${PANEL}): solo para organizaciones, con reportes y equipo. Las rutinas y las dietas se crean en la app.
- Precio: se cobra por usuario de la app. Pagan el gym o el entrenador independiente por sus usuarios; el cliente de un profesional no paga nada; el usuario directo paga su propio cupo. No hay montos publicados. La primera prueba es gratis.
- Descarga: ${PLAY || `acceso anticipado para Android; se pide escribiendo a ${CORREO}`}.
- Contacto y demo: ${CORREO}

## Páginas

- [Inicio](${u("/")}): qué es Rutina Club y para quién.
- [Cómo funciona la IA](${u("/como-funciona-la-ia")}): las reglas de la IA y la aprobación del profesional.
${audiencias.map((a) => `- [${a.nombre}](${u(a.href)})`).join("\n")}
- [Funciones](${u("/funciones")}): resumen de todo lo que hace la app y el panel.
- [Planes](${u("/planes")}): cómo se cobra, sin montos.
- [Preguntas frecuentes](${u("/preguntas")}): respuestas cortas.
- [Contacto](${u("/contacto")}): pedir la app, una demo o resolver dudas.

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
