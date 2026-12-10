// Datos del sitio que se repiten: enlaces, acciones y funciones.
export const APP = "https://app.rutinaclub.com"
export const CREAR = "https://app.rutinaclub.com/crear-cuenta"
export const CORREO = "hola@rutinaclub.com"
export const MAILTO = `mailto:${CORREO}`

export const funciones = [
  { href: "/funciones/rutinas", nombre: "Rutinas", linea: "Sesión guiada, serie por serie" },
  { href: "/funciones/nutricion", nombre: "Nutrición", linea: "Dietas y foto del plato" },
  { href: "/funciones/progreso", nombre: "Progreso", linea: "Peso, medidas y check-ins" },
  { href: "/funciones/mensajes", nombre: "Mensajes", linea: "Chat y avisos al teléfono" },
  { href: "/funciones/tu-marca", nombre: "Tu marca", linea: "Tu nombre, logo y color" },
  { href: "/funciones/equipo", nombre: "Equipo", linea: "Entrenadores y nutricionistas" },
] as const
