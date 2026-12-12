import { defineCollection } from "astro:content"
import { glob } from "astro/loaders"
import { z } from "astro/zod"

const guias = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/guias" }),
  schema: z.object({
    titulo: z.string().max(70),
    descripcion: z.string().max(170),
    resumen: z.string(),
    fecha: z.coerce.date(),
    actualizado: z.coerce.date(),
    lectura: z.number().int(),
  }),
})

export const collections = { guias }
