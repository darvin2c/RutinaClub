// Centroides de los distritos de Lima Metropolitana (43) y del Callao (7), para la cercanía del catálogo (§9.2).
//
// Fuente: `lima_callao_distritos.geojson` de joseluisq/peru-geojson-datasets (límites del IGN), commit 2c2a8ae7.
// https://raw.githubusercontent.com/joseluisq/peru-geojson-datasets/master/lima_callao_distritos.geojson
// Cada valor es el centroide (ponderado por área) del polígono del distrito, redondeado a 4 decimales. Comparado con
// juaneladio/peru-geojson (límites del INEI): coinciden a menos de 2 km en los 47 que trae ese segundo conjunto
// (La Punta, Santa Anita y Mi Perú solo tienen la primera fuente). En distritos grandes (Ate, Carabayllo,
// Lurigancho, Cieneguilla, Pachacámac, Ventanilla) el centroide puede quedar lejos del centro poblado.

export const DISTRICTS = {
  lima: { name: "Lima", lat: -12.0511, lng: -77.049 },
  ancon: { name: "Ancón", lat: -11.7019, lng: -77.0951 },
  ate: { name: "Ate", lat: -12.0326, lng: -76.8784 },
  barranco: { name: "Barranco", lat: -12.144, lng: -77.0208 },
  brena: { name: "Breña", lat: -12.0591, lng: -77.0506 },
  carabayllo: { name: "Carabayllo", lat: -11.8106, lng: -76.9613 },
  chaclacayo: { name: "Chaclacayo", lat: -11.9917, lng: -76.7668 },
  chorrillos: { name: "Chorrillos", lat: -12.1926, lng: -77.0081 },
  cieneguilla: { name: "Cieneguilla", lat: -12.0778, lng: -76.7786 },
  comas: { name: "Comas", lat: -11.9291, lng: -77.039 },
  el_agustino: { name: "El Agustino", lat: -12.0404, lng: -76.988 },
  independencia: { name: "Independencia", lat: -11.9874, lng: -77.046 },
  jesus_maria: { name: "Jesús María", lat: -12.0781, lng: -77.0483 },
  la_molina: { name: "La Molina", lat: -12.0872, lng: -76.9239 },
  la_victoria: { name: "La Victoria", lat: -12.0723, lng: -77.0174 },
  lince: { name: "Lince", lat: -12.0858, lng: -77.0357 },
  los_olivos: { name: "Los Olivos", lat: -11.9725, lng: -77.0744 },
  lurigancho: { name: "Lurigancho", lat: -11.9587, lng: -76.8013 },
  lurin: { name: "Lurín", lat: -12.2337, lng: -76.802 },
  magdalena_del_mar: { name: "Magdalena del Mar", lat: -12.0944, lng: -77.0667 },
  miraflores: { name: "Miraflores", lat: -12.1208, lng: -77.0291 },
  pachacamac: { name: "Pachacámac", lat: -12.1598, lng: -76.8102 },
  pucusana: { name: "Pucusana", lat: -12.4661, lng: -76.7755 },
  pueblo_libre: { name: "Pueblo Libre", lat: -12.0751, lng: -77.0657 },
  puente_piedra: { name: "Puente Piedra", lat: -11.8725, lng: -77.0865 },
  punta_hermosa: { name: "Punta Hermosa", lat: -12.269, lng: -76.7443 },
  punta_negra: { name: "Punta Negra", lat: -12.3035, lng: -76.7095 },
  rimac: { name: "Rímac", lat: -12.0237, lng: -77.0326 },
  san_bartolo: { name: "San Bartolo", lat: -12.369, lng: -76.7237 },
  san_borja: { name: "San Borja", lat: -12.0976, lng: -76.9953 },
  san_isidro: { name: "San Isidro", lat: -12.099, lng: -77.0368 },
  san_juan_de_lurigancho: { name: "San Juan de Lurigancho", lat: -11.9457, lng: -76.9715 },
  san_juan_de_miraflores: { name: "San Juan de Miraflores", lat: -12.1623, lng: -76.9682 },
  san_luis: { name: "San Luis", lat: -12.0741, lng: -76.9972 },
  san_martin_de_porres: { name: "San Martín de Porres", lat: -11.9929, lng: -77.0885 },
  san_miguel: { name: "San Miguel", lat: -12.0765, lng: -77.0901 },
  santa_anita: { name: "Santa Anita", lat: -12.0433, lng: -76.963 },
  santa_maria_del_mar: { name: "Santa María del Mar", lat: -12.4081, lng: -76.7669 },
  santa_rosa: { name: "Santa Rosa", lat: -11.8028, lng: -77.1643 },
  santiago_de_surco: { name: "Santiago de Surco", lat: -12.1267, lng: -76.9842 },
  surquillo: { name: "Surquillo", lat: -12.1134, lng: -77.0129 },
  villa_el_salvador: { name: "Villa El Salvador", lat: -12.2192, lng: -76.9452 },
  villa_maria_del_triunfo: { name: "Villa María del Triunfo", lat: -12.17, lng: -76.9193 },
  callao: { name: "Callao", lat: -12.0166, lng: -77.1215 },
  bellavista: { name: "Bellavista", lat: -12.06, lng: -77.1099 },
  carmen_de_la_legua_reynoso: { name: "Carmen de la Legua-Reynoso", lat: -12.0429, lng: -77.0904 },
  la_perla: { name: "La Perla", lat: -12.0702, lng: -77.116 },
  la_punta: { name: "La Punta", lat: -12.0716, lng: -77.1632 },
  mi_peru: { name: "Mi Perú", lat: -11.8543, lng: -77.1206 },
  ventanilla: { name: "Ventanilla", lat: -11.8792, lng: -77.131 },
} as const

export type DistrictKey = keyof typeof DISTRICTS

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "_")
    .replace(/^_|_$/g, "")

const ALIASES: Record<string, DistrictKey> = {
  surco: "santiago_de_surco",
  sjl: "san_juan_de_lurigancho",
  smp: "san_martin_de_porres",
  sjm: "san_juan_de_miraflores",
  vmt: "villa_maria_del_triunfo",
  ves: "villa_el_salvador",
  magdalena: "magdalena_del_mar",
  cercado: "lima",
  cercado_de_lima: "lima",
}

/** La clave del distrito a partir de lo que escribió la persona («Surco», «Jesús María»); null si no es de Lima. */
export function districtKey(text: string | null | undefined): DistrictKey | null {
  if (!text) return null
  const k = fold(text)
  if (k in DISTRICTS) return k as DistrictKey
  return ALIASES[k] ?? null
}

/** Distancia en km entre los centroides de dos distritos (haversine); null si alguno no se reconoce. */
export function districtKm(a: string | null | undefined, b: string | null | undefined): number | null {
  const ka = districtKey(a)
  const kb = districtKey(b)
  if (!ka || !kb) return null
  const p = DISTRICTS[ka]
  const q = DISTRICTS[kb]
  const rad = Math.PI / 180
  const dLat = (q.lat - p.lat) * rad
  const dLng = (q.lng - p.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}
