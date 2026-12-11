/**
 * Trabajo de fondo que no bloquea el pedido que lo origina (detectar dolor, resúmenes, el vigilante por evento).
 * `idle()` espera a que termine todo (pruebas y apagado). Un error queda en el log y no tumba nada.
 */
export class Background {
  private readonly pending = new Set<Promise<unknown>>()
  constructor(private readonly log: (message: string) => void) {}

  run(label: string, task: () => Promise<unknown>): void {
    const p = Promise.resolve()
      .then(task)
      .catch((err) => this.log(`${label}: ${(err as Error).stack ?? err}`))
      .finally(() => this.pending.delete(p))
    this.pending.add(p)
  }

  async idle(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending])
  }
}
