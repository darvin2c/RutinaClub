// Porciones caseras por grupo, con ajustes por palabras del nombre. Gramos de referencia redondeados,
// pensados para que el cliente registre rápido; siempre se puede escribir los gramos exactos.

import type { FoodGroup, Portion } from "./types.ts"

type Rule = { test: RegExp; portions: Portion[] }

const p = (label: string, grams: number): Portion => ({ label, grams })

/** Reglas por nombre: gana la primera que calce (dentro del grupo o en "cualquiera"). */
const NAME_RULES: Partial<Record<FoodGroup | "cualquiera", Rule[]>> = {
  cualquiera: [
    { test: /aceite/i, portions: [p("1 cucharadita", 5), p("1 cucharada", 14)] },
    { test: /mantequilla|margarina|manteca/i, portions: [p("1 cucharadita", 5), p("1 cucharada", 14)] },
    { test: /mayonesa|salsa|ketchup|mostaza|vinagre|sillao|crema de|untable/i, portions: [p("1 cucharada", 15)] },
    {
      test: /harina|maicena|almid[oó]n|f[eé]cula|polvo|sémola|semola/i,
      portions: [p("1 cucharada", 10), p("1/2 taza", 60)],
    },
    {
      test: /jugo|n[eé]ctar|refresco|chicha|bebida|leche(?! (condensada|en polvo))|yogurt|emoliente/i,
      portions: [p("1 vaso", 240), p("1 taza", 240)],
    },
    { test: /galleta/i, portions: [p("1 unidad", 8), p("1 paquete personal", 40)] },
  ],
  cereales: [
    { test: /^pan\b/i, portions: [p("1 unidad", 35), p("2 unidades", 70)] },
    { test: /cocid|sancochad|mote/i, portions: [p("1/2 taza", 80), p("1 taza", 160)] },
    {
      test: /avena|hojuela|cereal|kiwicha|quinua|cañihua|ca[nñ]ihua/i,
      portions: [p("3 cucharadas", 30), p("1/2 taza", 45)],
    },
    { test: /choclo/i, portions: [p("1 unidad mediana", 200), p("1/2 taza desgranado", 80)] },
    { test: /cancha|tostad/i, portions: [p("1 puñado", 30)] },
    {
      test: /fideo|tallar[ií]n|pasta|arroz|trigo|cebada|ma[ií]z/i,
      portions: [p("1/4 taza crudo", 45), p("1/2 taza crudo", 90)],
    },
  ],
  tuberculos: [
    { test: /yuca/i, portions: [p("1 trozo mediano", 100), p("1 taza", 150)] },
    { test: /seca|deshidratad|chu[nñ]o|harina|moraya/i, portions: [p("1/4 taza", 35)] },
    {
      test: /papa|camote|olluco|oca|arracacha|mashua|pituca/i,
      portions: [p("1 unidad mediana", 150), p("1 unidad chica", 80)],
    },
  ],
  leguminosas: [
    { test: /cocid|sancochad/i, portions: [p("1/2 taza", 90), p("1 taza", 180)] },
    { test: /fresc|verde|vaina/i, portions: [p("1/2 taza", 70)] },
    { test: /.*/, portions: [p("1/4 taza crudo", 45), p("1/2 taza crudo", 90)] },
  ],
  verduras: [
    { test: /aj[ií]|rocoto/i, portions: [p("1 unidad", 30), p("1 cucharada molido", 15)] },
    {
      test: /ajo|culantro|perejil|huacatay|or[eé]gano|hierbabuena|albahaca|tomillo/i,
      portions: [p("1 cucharadita", 3), p("1 cucharada", 8)],
    },
    { test: /lechuga|espinaca|acelga|col\b|berro|hojas/i, portions: [p("1 taza", 50), p("2 tazas", 100)] },
    {
      test: /tomate|cebolla|zanahoria|pepin|pimient|betarraga|zapallo|caigua|vainita|br[oó]coli|coliflor/i,
      portions: [p("1 unidad mediana", 120), p("1/2 taza picada", 70)],
    },
  ],
  frutas: [
    { test: /pasa|seca|seco|deshidratad|or[eé]j[oó]n/i, portions: [p("1 cucharada", 10), p("1 puñado", 30)] },
    { test: /lim[oó]n|lima\b/i, portions: [p("1 unidad", 40), p("1 cucharada de jugo", 15)] },
    { test: /pl[aá]tano|guineo/i, portions: [p("1 unidad mediana", 120)] },
    { test: /sand[ií]a|papaya|pi[nñ]a|mel[oó]n/i, portions: [p("1 tajada", 200), p("1 taza picada", 150)] },
    { test: /uva|fresa|ar[aá]ndano|cereza|aguaymanto|capul[ií]/i, portions: [p("1 taza", 150), p("10 unidades", 50)] },
  ],
  lacteos: [
    { test: /queso/i, portions: [p("1 tajada", 30), p("2 tajadas", 60)] },
    { test: /evaporada|condensada|crema/i, portions: [p("1 cucharada", 15), p("1/4 taza", 60)] },
    { test: /en polvo/i, portions: [p("1 cucharada", 10), p("2 cucharadas", 20)] },
  ],
  carnes: [
    { test: /hot dog|salchicha|chorizo/i, portions: [p("1 unidad", 45), p("2 unidades", 90)] },
    { test: /jam[oó]n|queso de chancho|mortadela|paté|pate\b/i, portions: [p("1 tajada", 20), p("2 tajadas", 40)] },
    { test: /chicharr[oó]n/i, portions: [p("1 porción", 80)] },
    { test: /h[ií]gado|coraz[oó]n|ri[nñ][oó]n|molleja|panza|mondongo|bofe/i, portions: [p("1 porción", 100)] },
    { test: /pierna|ala|encuentro/i, portions: [p("1 presa mediana", 120)] },
  ],
  pescados: [
    { test: /conserva|lata/i, portions: [p("1/2 lata", 80), p("1 lata", 160)] },
    {
      test: /camar[oó]n|langostino|concha|choro|almeja|calamar|pota|pulpo|marisc/i,
      portions: [p("1/2 taza", 80), p("1 taza", 150)],
    },
  ],
  huevos: [{ test: /codorniz/i, portions: [p("1 unidad", 10), p("5 unidades", 50)] }],
  grasas: [
    { test: /palta/i, portions: [p("1/4 unidad", 50), p("1/2 unidad", 100)] },
    { test: /aceituna/i, portions: [p("3 unidades", 15), p("6 unidades", 30)] },
    {
      test: /man[ií]|nuez|nueces|almendra|pecana|casta[nñ]a|semilla|ajonjol[ií]|ch[ií]a|linaza/i,
      portions: [p("1 cucharada", 10), p("1 puñado", 30)],
    },
  ],
  azucares: [
    {
      test: /az[uú]car|chancaca|panela|miel|mermelada|manjar|algarrobina/i,
      portions: [p("1 cucharadita", 5), p("1 cucharada", 15)],
    },
    { test: /chocolate|caramelo|turr[oó]n|alfajor|golosina|chupete/i, portions: [p("1 unidad", 30)] },
  ],
  bebidas: [
    { test: /pisco|ron\b|whisky|vodka|licor|aguardiente|ca[nñ]azo|anisado/i, portions: [p("1 copa", 45)] },
    { test: /cerveza/i, portions: [p("1 vaso", 300), p("1 botella", 620)] },
    { test: /vino/i, portions: [p("1 copa", 150)] },
  ],
}

const GROUP_DEFAULTS: Record<FoodGroup, Portion[]> = {
  cereales: [p("1 cucharada", 10), p("1/2 taza", 60)],
  tuberculos: [p("1 unidad mediana", 150), p("1/2 taza", 80)],
  leguminosas: [p("1/2 taza", 90)],
  verduras: [p("1/2 taza", 60), p("1 taza", 120)],
  frutas: [p("1 unidad mediana", 150), p("1/2 taza picada", 75)],
  lacteos: [p("1 vaso", 240), p("1/2 taza", 120)],
  carnes: [p("1 filete mediano", 100), p("1 porción", 150)],
  huevos: [p("1 unidad mediana", 50), p("2 unidades", 100)],
  pescados: [p("1 filete mediano", 120), p("1 porción", 150)],
  grasas: [p("1 cucharadita", 5), p("1 cucharada", 14)],
  azucares: [p("1 cucharadita", 5), p("1 cucharada", 15)],
  bebidas: [p("1 vaso", 240), p("1 taza", 240)],
  otros: [p("1 cucharadita", 5), p("1 cucharada", 15)],
}

export function portionsFor(name: string, group: FoodGroup): Portion[] {
  const rules = [...(NAME_RULES[group] ?? []), ...(NAME_RULES.cualquiera ?? [])]
  const hit = rules.find((r) => r.test.test(name))
  return [...(hit?.portions ?? GROUP_DEFAULTS[group]), p("100 g", 100)]
}

const SOUP =
  /sopa|caldo|chupe|crema de|aguadito|sustancia|sancochado|menestr[oó]n|cazuela|shambar|patasca|parihuela|consom[eé]|chilcano|want[aá]n/i

/** Porciones para preparaciones del grupo S del INS. */
export function dishPortions(name: string, subgroup: string): Portion[] {
  if (subgroup === "refrescos" || subgroup === "bebidas_desayuno") return [p("1 vaso", 240), p("1 jarra chica", 500)]
  if (subgroup === "postres") return [p("1 porción", 150), p("1/2 porción", 75)]
  if (/pollo a la brasa/i.test(name)) return [p("1/4 de pollo con papas", 450), p("1/8 de pollo con papas", 280)]
  if (SOUP.test(name)) return [p("1 plato", 450), p("1 taza", 250)]
  if (/cebiche|tiradito|jalea/i.test(name)) return [p("1 plato", 350), p("1/2 plato", 175)]
  if (subgroup === "entradas") return [p("1 plato", 250), p("1/2 plato", 125)]
  return [p("1 plato", 450), p("1/2 plato", 225)]
}
