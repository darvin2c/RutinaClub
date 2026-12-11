// De qué sale la animación de cada ejercicio de la biblioteca:
// - { tenset: id }: movimiento ya horneado de tenset (data/exercises/<id>-*.json en el commit fijado).
// - { custom: nombre }: movimiento propio de easyGym (custom/<nombre>.ts), para lo que tenset no trae.
// `note` explica cuando la animación es una variante cercana y no el mismo ejercicio.

import { MESH_MUSCLES, type MeshMuscle } from "./export/muscles.ts"

import type { Tweak } from "./export/page.tsx"

export type Source = ({ tenset: number; tweak?: Tweak } | { custom: string }) & {
  note?: string
  /** cámara con la que abre la app: azimut en grados (0 = de frente) y elevación (y del vector de dirección) */
  view?: { az: number; elev: number }
  /** vista lateral del video (azimut y elevación); por defecto, 55° más allá de la principal */
  sideAz?: number
  sideElev?: number
  /** "bottom": el bucle arranca en la posición estirada (curl, jalón...); por defecto, en la contracción */
  start?: "top" | "bottom"
  /** accesorios de tenset que no se exportan (claves de la escena) */
  hide?: string[]
  /** piezas de equipo que el render de Blender oculta, por medidas en m (p. ej. collarines que chocan con el puño) */
  hidePieces?: [number, number, number][]
}

const t = (id: number, note?: string): Source => (note ? { tenset: id, note } : { tenset: id })
const c = (name: string, note?: string): Source => (note ? { custom: name, note } : { custom: name })

export const SOURCES: Record<string, Source> = {
  // pecho
  "press-de-banca-plano-con-barra": {
    tenset: 101,
    // tenset toca el pecho alto (-0.05): se baja a la línea de los pezones, con antebrazos verticales abajo
    tweak: { touchY: -0.1, params: { gripWidth: 1.55 } },
    hide: ["rack"], // sin rack: la barra se cruzaba visualmente con los parantes
    // 3/4 desde los pies en diagonal, como MoveKit. A -30 la barra (2.2 m) iba casi horizontal y, en vertical 4:5,
    // fijaba el ancho del encuadre: la figura quedaba chica. El ancho proyectado de la barra (2.2·cos az) y el del
    // cuerpo (≈2·sin az) se igualan cerca de -48°, donde el conjunto es más angosto y la cámara se acerca. Elevación
    // 0.45 en vez de 0.6: la de 0.6 era casi cenital, tapaba la cabeza y aplanaba el relieve.
    view: { az: -50, elev: 0.45 },
    // lateral desde la cabecera a 45°. A -110 el disco cercano tapaba el pecho en la bajada: la línea de la cámara al
    // esternón pasaba a ≈0.4 m del disco (radio 0.22 m más el manguito). A -135 pasa a ≈1.1 m y el disco queda a
    // un lado de la cabeza; se ve el recorrido vertical de la barra sobre el pecho.
    sideAz: -135,
    sideElev: 0.3,
  },
  "press-de-banca-inclinado-con-barra": t(103),
  "press-de-banca-declinado-con-barra": t(116),
  "press-de-banca-plano-con-mancuernas": t(107),
  "press-inclinado-con-mancuernas": t(102),
  "aperturas-planas-con-mancuernas": t(112),
  "aperturas-inclinadas-con-mancuernas": t(130),
  "press-de-pecho-en-maquina": t(108),
  "aperturas-en-maquina-peck-deck": t(110),
  "cruce-de-poleas-alto": t(105),
  "cruce-de-poleas-bajo": t(111),
  "planchas-flexiones-de-pecho": t(113),
  "planchas-con-manos-en-el-banco": t(114),
  "planchas-declinadas": t(115),
  "fondos-en-paralelas-para-pecho": t(104),
  "pullover-con-mancuerna": t(326),
  "press-de-pecho-con-banda": t(128),
  "press-de-pecho-apretando-disco": c("press-apretando-disco"),
  "planchas-en-trx": t(126, "anillas en lugar de TRX: mismo movimiento de flexión suspendida"),
  "press-inclinado-en-maquina-smith": t(109),
  "press-en-el-piso-con-kettlebell": t(119),
  // espalda
  "jalon-al-pecho": t(303),
  "jalon-con-agarre-cerrado-triangulo": t(311),
  "jalon-con-agarre-supino": t(329),
  "jalon-unilateral-en-polea-alta": t(330),
  "remo-sentado-en-polea-baja": t(305),
  "remo-con-barra-inclinado": t(304),
  "remo-pendlay": t(318),
  "remo-con-mancuerna-a-una-mano": t(307),
  "remo-con-mancuernas-en-banco-inclinado": t(306),
  "remo-en-barra-t": t(316),
  "remo-en-maquina": t(338, "remo con pecho apoyado en máquina de barra T"),
  dominadas: t(301),
  "dominadas-con-agarre-supino": t(309),
  "dominadas-asistidas-en-maquina": t(302),
  "dominadas-asistidas-con-banda": t(334),
  "remo-invertido": t(313),
  "remo-en-trx": t(322, "anillas en lugar de TRX: mismo remo suspendido"),
  "remo-con-kettlebell-a-una-mano": t(321),
  "remo-sentado-con-banda": t(323),
  "pullover-en-polea-alta-con-soga": t(325),
  "hiperextensiones-en-banco-romano": t(505),
  "superman-en-el-piso": t(842),
  "encogimientos-con-barra": t(314),
  "encogimientos-con-mancuernas": t(308),
  // hombros
  "press-militar-con-barra": t(201),
  "press-de-hombros-con-mancuernas-sentado": t(202),
  "press-arnold": t(216),
  "press-de-hombros-en-maquina": t(208),
  "press-de-hombros-en-maquina-smith": t(212),
  "elevaciones-laterales-con-mancuernas": t(203),
  "elevaciones-laterales-en-polea": t(204),
  "elevaciones-laterales-en-maquina": c("elevacion-lateral-maquina"),
  "elevaciones-laterales-con-banda": t(225),
  "elevaciones-frontales-con-mancuernas": t(209),
  "elevacion-frontal-con-disco": t(234),
  "pajaros-con-mancuernas": t(210),
  "aperturas-invertidas-en-peck-deck": t(205),
  "face-pull-en-polea-con-soga": t(206),
  "separaciones-con-banda": t(228),
  "remo-al-menton-con-barra": c("remo-al-menton-barra"),
  "press-de-hombro-con-kettlebell-a-una-mano": t(220),
  "press-landmine-a-una-mano": t(219),
  "planchas-en-pica": t(223),
  // bíceps
  "curl-biceps-barra": { tenset: 710, start: "bottom" },
  "curl-barra-z": t(701),
  "curl-alterno-mancuernas": {
    tenset: 711,
    start: "bottom",
    hidePieces: [[0.05, 0.05, 0.014]],
    note: "tenset 711 es el curl con mancuernas simultáneo: el alterno es el mismo gesto, un brazo a la vez",
  },
  "curl-martillo": t(703),
  "curl-martillo-polea-cuerda": t(719),
  "curl-concentrado": t(724),
  "curl-inclinado-mancuernas": t(702),
  "curl-predicador-barra-z": t(720),
  "curl-predicador-maquina": t(721, "curl en banco predicador con mancuerna, el mismo recorrido que la máquina"),
  "curl-biceps-polea-baja": t(713),
  "curl-biceps-polea-alta": t(729),
  "curl-arana": t(712),
  "curl-21-barra": t(710, "se muestra el recorrido completo del curl; las 21 lo parten en tres tramos"),
  "curl-zottman": t(725),
  "curl-biceps-banda": t(727),
  "curl-biceps-kettlebell": c("curl-kettlebell"),
  // tríceps
  "press-frances-barra-z": t(706),
  "press-frances-mancuernas": t(738),
  "extension-triceps-polea-barra": t(715),
  "extension-triceps-polea-cuerda": t(704),
  "extension-triceps-polea-unilateral": t(734),
  "extension-triceps-tras-nuca-polea": t(705),
  "extension-triceps-tras-nuca-mancuerna": t(716),
  "patada-triceps-mancuerna": t(717),
  "fondos-en-banco": t(733),
  "fondos-paralelas-triceps": t(718),
  "fondos-maquina": t(718, "fondo con el torso vertical, el mismo gesto que la máquina de fondos"),
  "press-banca-agarre-cerrado": t(707),
  "flexiones-diamante": t(732),
  "extension-triceps-maquina": t(715, "extensión de codo hacia abajo, el mismo gesto que la máquina"),
  "extension-triceps-banda": t(741),
  "extension-triceps-kettlebell": c("extension-tras-nuca-kettlebell"),
  // antebrazos
  "curl-muneca-barra": t(746),
  "curl-muneca-inverso-mancuerna": t(709),
  "curl-invertido-barra": t(714, "barra Z en lugar de barra recta"),
  "curl-muneca-polea": t(748),
  "colgarse-barra": c("colgarse-barra"),
  "enrollador-muneca": c("enrollador-muneca"),
  "agarre-pinza-discos": c("agarre-pinza-discos"),
  "sosten-kettlebell-invertida": c("sosten-kettlebell-invertida"),
  // abdomen
  "crunch-abdominal": t(805),
  "crunch-inverso": t(819),
  plancha: t(804),
  "plancha-lateral": t(803),
  "plancha-toque-hombro": t(828),
  "bicicleta-abdominal": t(820),
  "tijeras-abdominales": t(836),
  "elevacion-piernas-suelo": t(807),
  "elevacion-piernas-colgado": t(802),
  "elevacion-rodillas-paralelas": t(826),
  "abdominales-banco-declinado": t(818),
  "crunch-polea-alta": t(801),
  "crunch-maquina": t(834, "crunch con disco en el pecho, el mismo gesto que la máquina"),
  "lenador-polea": t(809),
  "press-pallof-banda": t(823),
  "giros-rusos-disco": t(821),
  "abdominal-balon-medicinal": c("abdominal-balon-medicinal"),
  "rueda-abdominal": t(810),
  "rodillas-al-pecho-trx": c("rodillas-al-pecho-trx"),
  "abdominales-en-v": t(837),
  "bicho-muerto": t(813),
  "paseo-maleta-kettlebell": c("paseo-maleta-kettlebell"),
  "molino-kettlebell": c("molino-kettlebell"),
  // piernas
  "sentadilla-con-barra": { tenset: 401, view: { az: -40, elev: 0.2 } },
  "sentadilla-frontal-con-barra": t(406),
  "sentadilla-goblet-con-kettlebell": t(417),
  "prensa-de-piernas": t(402),
  "extension-de-cuadriceps": t(404),
  "sentadilla-hack": t(413),
  "sentadilla-en-smith": t(407),
  "sentadilla-libre": t(408),
  "zancadas-con-mancuernas": t(425),
  "zancadas-caminando": t(411),
  "sentadilla-bulgara": t(403),
  "step-up-al-banco": t(410),
  "sentadilla-pistola": t(432, "pistola con cajón detrás como tope de profundidad"),
  "saltos-al-cajon": c("saltos-al-cajon"),
  "hip-thrust-con-barra": t(502),
  "hip-thrust-en-maquina": t(531, "hip thrust guiado en máquina Smith"),
  "puente-de-gluteos": t(511),
  "puente-de-gluteos-a-una-pierna": t(533),
  "patada-de-gluteo-en-polea": t(534),
  "patada-de-gluteo-con-banda": c("patada-gluteo-banda"),
  "abduccion-de-cadera-en-maquina": t(506),
  "caminata-lateral-con-banda": t(537),
  "abduccion-de-cadera-en-cuadrupedia": c("abduccion-cuadrupedia"),
  "zancada-reversa-con-mancuernas": t(409),
  "pull-through-en-polea": t(513),
  "hiperextension-para-gluteos": t(528, "hiperextensión inversa: la cadera se extiende con el torso apoyado"),
  "peso-muerto-rumano": t(501),
  "peso-muerto-rumano-con-mancuernas": t(509),
  "peso-muerto-rumano-con-kettlebell": t(519),
  "peso-muerto-a-una-pierna-con-mancuerna": t(510),
  "curl-femoral-acostado": t(504),
  "curl-femoral-sentado": t(503),
  "buenos-dias-con-barra": t(522),
  "curl-nordico": t(512),
  "curl-femoral-con-pelota": c("curl-femoral-pelota"),
  "elevacion-de-talones-de-pie-en-maquina": t(601),
  "elevacion-de-talones-sentado": t(602),
  "elevacion-de-talones-en-prensa": t(605),
  "elevacion-de-talones-con-mancuernas": c("talones-mancuernas"),
  "elevacion-de-talones-a-una-pierna-en-escalon": t(606),
  "elevacion-de-talones-en-smith": t(607),
  "aduccion-de-cadera-en-maquina": t(507),
  "sentadilla-sumo-con-mancuerna": t(421),
  "zancada-lateral": t(426),
  "aduccion-en-polea": t(515),
  "plancha-copenhague": t(538),
  "peso-muerto-convencional": t(508),
  // cuerpo completo y cardio
  burpees: c("burpees"),
  "swing-con-kettlebell": t(518),
  "thruster-con-mancuernas": c("thruster-mancuernas"),
  "cargada-de-potencia": c("cargada-de-potencia"),
  "caminata-del-granjero": c("caminata-del-granjero"),
  "wall-ball-con-balon-medicinal": c("wall-ball"),
  "empuje-de-trineo": c("empuje-de-trineo"),
  "levantamiento-turco-con-kettlebell": c("levantamiento-turco"),
  "volteo-de-llanta": c("volteo-de-llanta"),
  "trote-en-faja": c("trote-en-faja"),
  "caminata-inclinada-en-faja": c("caminata-inclinada"),
  "bicicleta-estatica": c("bicicleta-estatica"),
  eliptica: c("eliptica"),
  "remo-ergometro": c("remo-ergometro"),
  "saltar-soga": c("saltar-soga"),
  "ondas-con-soga-de-batalla": c("soga-de-batalla"),
  "escaladora-de-gradas": c("escaladora"),
  "bicicleta-de-aire": c("bicicleta-de-aire"),
  "saltos-de-tijera": c("saltos-de-tijera"),
  "mountain-climbers": t(816),
}

/** Músculos que trabajan en cardio y cuerpo completo cuando el ejercicio no lista ninguno con superficie. */
const FALLBACK: Record<string, MeshMuscle[]> = {
  cardio: ["cuadriceps", "gluteos", "pantorrillas"],
  cuerpo_completo: ["cuadriceps", "gluteos", "hombros"],
}

/** Lista de demo3d.muscles: el principal primero, solo músculos con superficie en el avatar. */
export function demoMuscles(e: { primaryMuscle: string; secondaryMuscles: string[] }): MeshMuscle[] {
  const isMesh = (m: string): m is MeshMuscle => (MESH_MUSCLES as readonly string[]).includes(m)
  const list = [e.primaryMuscle, ...e.secondaryMuscles].filter(isMesh)
  const unique = [...new Set(list)]
  if (unique.length) return unique
  return FALLBACK[e.primaryMuscle] ?? ["cuadriceps"]
}
