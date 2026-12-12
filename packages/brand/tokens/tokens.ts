// Rutina Club: tokens de marca. Generado por packages/brand/scripts/generar.mjs; no editar a mano.

export const color = {
  naranja: "#FF5A1F",
  naranjaClaro: "#FF6A33",
  naranjaTexto: "#C2410C",
  naranjaTextoOscuro: "#FF8A5C",
  grafito: "#1D2026",
  amarillo: "#FFC233",
  blanco: "#FFFFFF",
  negro: "#000000",
} as const

export const neutros = {
  "0": "#FFFFFF",
  "50": "#F3F4F6",
  "100": "#ECEEF1",
  "200": "#DADDE3",
  "300": "#C3C7CE",
  "400": "#A3A9B5",
  "500": "#7C828E",
  "600": "#5B616E",
  "700": "#3A3F4A",
  "800": "#2B2F37",
  "900": "#1D2026",
  "950": "#15171C",
} as const

export const tema = {
  claro: {
    fondo: "#F3F4F6",
    superficie: "#FFFFFF",
    "superficie-2": "#ECEEF1",
    borde: "#DADDE3",
    texto: "#1D2026",
    "texto-suave": "#5B616E",
    primario: "#FF5A1F",
    "primario-texto": "#C2410C",
    "sobre-primario": "#FFFFFF",
    acento: "#FFC233",
    "sobre-acento": "#1D2026",
    foco: "#1D2026",
    ok: "#1F9D55",
    "ok-texto": "#157A41",
    aviso: "#E8A10C",
    "aviso-texto": "#8A5A00",
    error: "#D92D20",
    "error-texto": "#B42318",
    info: "#2F6FDE",
    "info-texto": "#1F5BC4",
  },
  oscuro: {
    fondo: "#15171C",
    superficie: "#1F232A",
    "superficie-2": "#2B2F37",
    borde: "#3A3F4A",
    texto: "#F2F3F5",
    "texto-suave": "#A3A9B5",
    primario: "#FF5A1F",
    "primario-texto": "#FF8A5C",
    "sobre-primario": "#FFFFFF",
    acento: "#FFC233",
    "sobre-acento": "#15171C",
    foco: "#FFC233",
    ok: "#3DD68C",
    "ok-texto": "#3DD68C",
    aviso: "#F5B83D",
    "aviso-texto": "#F5B83D",
    error: "#FF6B5E",
    "error-texto": "#FF8A80",
    info: "#6EA2FF",
    "info-texto": "#8DB6FF",
  },
} as const

export const tipo = {
  titulos: {
    familia: "Bricolage Grotesque",
    respaldo: "ui-sans-serif, system-ui, sans-serif",
    pesos: [700, 800],
  },
  texto: {
    familia: "Figtree",
    respaldo: "ui-sans-serif, system-ui, sans-serif",
    pesos: [400, 500, 600, 700],
  },
  escala: {
    xs: 12,
    sm: 14,
    base: 16,
    md: 18,
    lg: 20,
    xl: 25,
    "2xl": 31,
    "3xl": 39,
    "4xl": 49,
    "5xl": 61,
    "6xl": 76,
  },
  interlineado: {
    titulo: 1.05,
    subtitulo: 1.2,
    texto: 1.5,
  },
  interletrado: {
    display: "-0.035em",
    titulo: "-0.02em",
    texto: "0",
  },
} as const

export const forma = {
  radio: {
    sm: 4,
    md: 6,
    lg: 10,
    xl: 16,
    pildora: 999,
  },
} as const

export const simbolo = {
  grilla: 48,
  trazo: 7.5,
  r: "M9 41V8h9.5a8 8 0 0 1 0 16H9",
  check: "M17 24.5l6.5 13L43 8.5",
  caja: {
    x0: 5.25,
    y0: 4.25,
    x1: 46.75,
    y1: 44.75,
  },
  extremos: "round",
} as const

export const simboloChico = {
  grilla: 16,
  r: {
    d: "M3 15V2h3a3 3 0 0 1 0 6H3",
    trazo: 2,
  },
  check: {
    d: "M5.5 8l2.5 4.5L14 2.5",
    trazo: 2.2,
  },
  extremos: "butt",
  union: "miter",
} as const
