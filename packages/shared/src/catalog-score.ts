// Orden del catálogo de profesionales (docs/API-IA.md §9.2). No hay forma de pagar para subir.
//   score = 0.40·R + 0.25·C + 0.20·T + 0.15·D
// R: rating bayesiano (n·prom + 10·4.0) / (n + 10), de 1–5 a 0–1. C: cumplimiento medio de sus clientes, 0–1.
// T: 1 − min(respuesta en minutos, 1440) / 1440. D: cercanía, 1 en el mismo distrito y baja hasta 0 a 15 km; solo
// online vale 0.5. Con menos de 3 clientes activos (o sin dato), C y T usan el promedio del catálogo.
import { districtKey, districtKm } from "./districts"

export const SCORE_WEIGHTS = { R: 0.4, C: 0.25, T: 0.2, D: 0.15 } as const
export const BAYES_PRIOR = { n: 10, mean: 4.0 } as const
export const NEAR_MAX_KM = 15
export const MIN_CLIENTS_FOR_STATS = 3

export type ScoreInput = {
  rating: number | null
  reviewsCount: number
  activeClients: number
  compliancePct: number | null
  responseMedianMinutes: number | null
  modality: ("presencial" | "online")[]
  districts: string[]
}
export type CatalogAverages = { C: number; T: number }

export function bayesRating(avg: number | null, n: number): number {
  const sum = (avg ?? 0) * n
  return (sum + BAYES_PRIOR.n * BAYES_PRIOR.mean) / (n + BAYES_PRIOR.n)
}

export function responseScore(minutes: number): number {
  return 1 - Math.min(Math.max(minutes, 0), 1440) / 1440
}

/** Distancia (km) al distrito más cercano donde atiende en persona; null si no se puede calcular. */
export function nearestKm(p: Pick<ScoreInput, "modality" | "districts">, near: string | null): number | null {
  if (!near || !p.modality.includes("presencial")) return null
  const ds = p.districts.map((d) => districtKm(near, d)).filter((x): x is number => x !== null)
  return ds.length ? Math.min(...ds) : null
}

export function nearness(p: Pick<ScoreInput, "modality" | "districts">, near: string | null): number {
  const online = p.modality.includes("online") ? 0.5 : 0
  if (!near || !districtKey(near)) return online || 0.5
  const same = p.modality.includes("presencial") && p.districts.some((d) => districtKey(d) === districtKey(near))
  if (same) return 1
  const km = nearestKm(p, near)
  const presencial = km === null ? 0 : Math.max(0, 1 - km / NEAR_MAX_KM)
  return Math.max(presencial, online)
}

/** Las partes del puntaje, para probarlas y para explicarlo. */
export function scoreParts(p: ScoreInput, avg: CatalogAverages, near: string | null) {
  const R = (bayesRating(p.rating, p.reviewsCount) - 1) / 4
  const enough = p.activeClients >= MIN_CLIENTS_FOR_STATS
  const C = enough && p.compliancePct !== null ? p.compliancePct / 100 : avg.C
  const T = enough && p.responseMedianMinutes !== null ? responseScore(p.responseMedianMinutes) : avg.T
  const D = nearness(p, near)
  return { R, C, T, D }
}

export function proScore(p: ScoreInput, avg: CatalogAverages, near: string | null): number {
  const { R, C, T, D } = scoreParts(p, avg, near)
  return SCORE_WEIGHTS.R * R + SCORE_WEIGHTS.C * C + SCORE_WEIGHTS.T * T + SCORE_WEIGHTS.D * D
}

/** Promedios del catálogo para quienes tienen pocos clientes (solo con los que sí tienen datos). */
export function catalogAverages(list: ScoreInput[]): CatalogAverages {
  const withData = list.filter((p) => p.activeClients >= MIN_CLIENTS_FOR_STATS)
  const cs = withData.map((p) => p.compliancePct).filter((x): x is number => x !== null)
  const ts = withData.map((p) => p.responseMedianMinutes).filter((x): x is number => x !== null)
  return {
    C: cs.length ? cs.reduce((a, b) => a + b, 0) / cs.length / 100 : 0.5,
    T: ts.length ? ts.map(responseScore).reduce((a, b) => a + b, 0) / ts.length : 0.5,
  }
}
