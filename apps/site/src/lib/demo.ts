// Los tres ejemplos de la demostración de la portada. Todo sale del catálogo real (el mismo seed de @easygym/db):
// si un ejercicio o un alimento deja de existir, el build falla en vez de mostrar algo inventado.
import ejercicios from "../../../../packages/db/seed/data/exercises.json"
import alimentos from "../../../../packages/db/seed/data/foods.json"

const ejercicio = (nombre: string) => {
  const e = ejercicios.find((x) => x.name === nombre)
  if (!e) throw new Error(`No existe el ejercicio: ${nombre}`)
  return e.name
}

/** Un alimento con su porción casera y las kcal que salen de la tabla (por 100 g × gramos). */
const alimento = (nombre: string, porcion: string) => {
  const a = alimentos.find((x) => x.name === nombre)
  if (!a) throw new Error(`No existe el alimento: ${nombre}`)
  const p = a.portions.find((x) => x.label === porcion)
  if (!p) throw new Error(`${nombre} no tiene la porción ${porcion}`)
  return { nombre: a.name, porcion: p.label, kcal: Math.round((a.per100g.kcal * p.grams) / 100) }
}

export interface Fila {
  /** Lo principal de la fila: el ejercicio o el alimento. */
  nombre: string
  /** Lo secundario: series y repeticiones, o la porción. */
  detalle: string
  /** A la derecha: tiempo de descanso o kcal. */
  dato: string
  /** Una fila que la IA cambió (en los ajustes): lo que había antes. */
  antes?: string
}

export interface Bloque {
  titulo: string
  nota?: string
  filas: Fila[]
}

export interface Ejemplo {
  id: string
  pestaña: string
  pedido: string
  cliente: string
  titulo: string
  porque: string
  bloques: Bloque[]
  aprobado: string
}

const serie = (nombre: string, detalle: string, descanso: string): Fila => ({
  nombre: ejercicio(nombre),
  detalle,
  dato: descanso,
})

const plato = (nombre: string, porcion: string): Fila => {
  const a = alimento(nombre, porcion)
  return { nombre: a.nombre, detalle: a.porcion, dato: `${a.kcal} kcal` }
}

const almuerzo = (titulo: string, filas: Fila[]): Bloque => {
  const total = filas.reduce((s, f) => s + Number.parseInt(f.dato, 10), 0)
  return { titulo, nota: `${total} kcal`, filas }
}

export const EJEMPLOS: Ejemplo[] = [
  {
    id: "rutina",
    pestaña: "Rutina",
    pedido: "Rutina para Sofía, 3 días, empieza de cero, trabaja de pie todo el día.",
    cliente: "Sofía",
    titulo: "Cuerpo completo, 3 días",
    porque:
      "Empieza de cero: cuerpo completo con máquinas guiadas para aprender el movimiento. Como pasa el día de pie, nada de saltos ni series largas de pie.",
    bloques: [
      {
        titulo: "Día A · lunes",
        nota: "37 min",
        filas: [
          serie("Sentadilla en Smith", "3 × 10–15", "90 s"),
          serie("Press de pecho en máquina", "3 × 10–15", "90 s"),
          serie("Remo en máquina", "3 × 10–15", "90 s"),
          serie("Hip thrust en máquina", "3 × 10–15", "90 s"),
          serie("Crunch en máquina", "3 × 12–15", "60 s"),
        ],
      },
    ],
    aprobado: "Le llegó a Sofía. Empieza el lunes.",
  },
  {
    id: "dieta",
    pestaña: "Dieta",
    pedido: "Almuerzos para Martín, unas 500 kcal, come en la oficina y le encanta el lomo saltado.",
    cliente: "Martín",
    titulo: "Almuerzos de la semana",
    porque:
      "Platos de menú que encuentra cerca de la oficina, en media porción y con ensalada para llegar a unas 500 kcal. Las calorías salen de las Tablas Peruanas del INS/CENAN.",
    bloques: [
      almuerzo("Lunes", [
        plato("Lomo saltado con arroz", "1/2 plato"),
        plato("Ensalada", "1/2 plato"),
        plato("Carambola, refresco natural, cocido, sin azúcar", "1 vaso"),
      ]),
      almuerzo("Martes", [
        plato("Arroz con pollo", "1/2 plato"),
        plato("Ensalada", "1/2 plato"),
        plato("Huevo de gallina entero, sancochado en agua", "1 unidad mediana"),
      ]),
    ],
    aprobado: "Le llegó a Martín. Empieza el lunes.",
  },
  {
    id: "ajuste",
    pestaña: "Ajuste",
    pedido: "Lucía dice que le duele la rodilla cuando hace la sentadilla.",
    cliente: "Lucía",
    titulo: "Ajuste para Lucía",
    porque:
      "No diagnostica: propone bajar la carga en la rodilla mientras se lo preguntas. Si el dolor sigue, sugiere que lo vea un especialista.",
    bloques: [
      {
        titulo: "Día A · lunes",
        nota: "1 fila cambiada",
        filas: [
          { ...serie("Puente de glúteos", "3 × 12–15", "60 s"), antes: ejercicio("Sentadilla en Smith") },
          serie("Press de pecho en máquina", "3 × 10–15", "90 s"),
          serie("Remo en máquina", "3 × 10–15", "90 s"),
        ],
      },
    ],
    aprobado: "Le llegó a Lucía, con tu mensaje.",
  },
]
