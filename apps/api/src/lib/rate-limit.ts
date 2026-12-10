/** Límite de intentos en memoria (ventana deslizante) por clave. Un solo proceso de la API. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>()
  constructor(
    readonly max: number,
    readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const since = this.now() - this.windowMs
    const list = (this.hits.get(key) ?? []).filter((t) => t > since)
    if (list.length) this.hits.set(key, list)
    else this.hits.delete(key)
    return list
  }

  /** Milisegundos hasta poder intentar de nuevo (0 si todavía hay cupo). No cuenta el intento. */
  retryAfter(key: string): number {
    const list = this.recent(key)
    if (list.length < this.max) return 0
    return Math.max(1000, (list[0] as number) + this.windowMs - this.now())
  }

  hit(key: string) {
    const list = this.recent(key)
    list.push(this.now())
    this.hits.set(key, list)
    if (this.hits.size > 50_000) this.prune()
  }

  reset(key: string) {
    this.hits.delete(key)
  }

  private prune() {
    for (const key of [...this.hits.keys()]) this.recent(key)
  }
}

/** "1 minuto", "15 minutos". */
export function minutesText(ms: number) {
  const m = Math.max(1, Math.ceil(ms / 60000))
  return m === 1 ? "1 minuto" : `${m} minutos`
}
