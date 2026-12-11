/**
 * Corridas de los hilos de IA (docs/API-IA.md §4.6): una cola en memoria con concurrencia fija; cada evento se
 * GUARDA en `ai_run_events` (con su `seq`) y luego se publica en vivo. Así una conexión que se cae y vuelve con
 * `Last-Event-ID` no pierde nada. Una corrida que falla termina en `failed` con su evento `run`; nunca tumba la API.
 */
import { EventEmitter } from "node:events"
import { aiRunEvents, aiRuns, type Db } from "@easygym/db"
import { and, eq, inArray, lt, sql } from "drizzle-orm"

export type StreamEvent = { event: string; data: unknown; id?: string }

export class RunCanceled extends Error {
  constructor() {
    super("Corrida cancelada")
  }
}

export type RunHandle = {
  runId: string
  threadId: string
  /** Guarda y publica un evento de la corrida. */
  emit: (event: string, data: unknown) => Promise<void>
  readonly canceled: boolean
  /** Lanza `RunCanceled` si pidieron cancelar (se llama entre pasos). */
  check: () => void
}

type Job = (run: RunHandle) => Promise<void>
type Pending = { runId: string; threadId: string; purpose: string; job: Job; onEnd?: (status: string) => Promise<void> }

export class RunQueue {
  private readonly bus = new EventEmitter()
  private readonly queue: Pending[] = []
  private readonly canceled = new Set<string>()
  private readonly running = new Set<string>()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly seqs = new Map<string, number>()

  constructor(private readonly opts: { db: Db; log: (m: string) => void; concurrency: number }) {
    this.bus.setMaxListeners(0)
  }

  /** Al arrancar la API: lo que quedó a medias termina en `failed`. */
  async recoverInterrupted() {
    const rows = await this.opts.db
      .update(aiRuns)
      .set({ status: "failed", error: "Se interrumpió, vuelve a intentarlo.", finishedAt: new Date() })
      .where(inArray(aiRuns.status, ["queued", "running"]))
      .returning({ id: aiRuns.id })
    if (rows.length) this.opts.log(`Corridas de IA interrumpidas: ${rows.length}`)
  }

  /** Borra los eventos de más de 24 h (las corridas quedan; solo se van sus eventos). */
  async purgeOldEvents(now: Date) {
    await this.opts.db.delete(aiRunEvents).where(lt(aiRunEvents.createdAt, new Date(now.getTime() - 86400000)))
  }

  subscribe(threadId: string, fn: (e: StreamEvent) => void): () => void {
    this.bus.on(threadId, fn)
    return () => this.bus.off(threadId, fn)
  }

  /** Publica algo del hilo que no es de una corrida (un mensaje de la persona, el hilo aprobado…). */
  publish(threadId: string, event: string, data: unknown) {
    this.bus.emit(threadId, { event, data })
  }

  isActive(runId: string) {
    return this.running.has(runId) || this.queue.some((p) => p.runId === runId)
  }

  enqueue(p: Pending) {
    this.queue.push(p)
    this.pump()
  }

  /** Pide cancelar: si está en cola sale de ella; si corre, para en el próximo `check()`. */
  async cancel(runId: string): Promise<boolean> {
    const i = this.queue.findIndex((p) => p.runId === runId)
    if (i >= 0) {
      const [p] = this.queue.splice(i, 1)
      await this.finish(p as Pending, "canceled", null)
      return true
    }
    if (this.running.has(runId)) {
      this.canceled.add(runId)
      return true
    }
    return false
  }

  /** Espera a que no quede nada corriendo ni en cola (pruebas y apagado). */
  async idle() {
    while (this.pending.size || this.queue.length) await Promise.allSettled([...this.pending])
  }

  private pump() {
    while (this.running.size < this.opts.concurrency && this.queue.length) {
      const p = this.queue.shift() as Pending
      this.running.add(p.runId)
      const task = this.execute(p).finally(() => {
        this.running.delete(p.runId)
        this.canceled.delete(p.runId)
        this.pending.delete(task)
        this.pump()
      })
      this.pending.add(task)
    }
  }

  private async nextSeq(runId: string) {
    let n = this.seqs.get(runId)
    if (n === undefined) {
      const [row] = await this.opts.db
        .select({ n: sql<number>`coalesce(max(${aiRunEvents.seq}), 0)` })
        .from(aiRunEvents)
        .where(eq(aiRunEvents.runId, runId))
      n = Number(row?.n ?? 0)
    }
    this.seqs.set(runId, n + 1)
    return n + 1
  }

  private async emit(p: Pick<Pending, "runId" | "threadId">, event: string, data: unknown) {
    const seq = await this.nextSeq(p.runId)
    await this.opts.db.insert(aiRunEvents).values({ runId: p.runId, seq, event, data: data as object })
    this.bus.emit(p.threadId, { event, data, id: `${p.runId}:${seq}` } satisfies StreamEvent)
  }

  private async finish(p: Pending, status: "done" | "failed" | "canceled", error: string | null) {
    await this.opts.db
      .update(aiRuns)
      .set({ status, error, finishedAt: new Date() })
      .where(and(eq(aiRuns.id, p.runId), inArray(aiRuns.status, ["queued", "running"])))
    try {
      await p.onEnd?.(status)
    } catch (err) {
      this.opts.log(`Al cerrar la corrida ${p.runId}: ${(err as Error).message}`)
    }
    await this.emit(p, "run", { runId: p.runId, status, purpose: p.purpose }).catch(() => {})
    this.seqs.delete(p.runId)
  }

  private async execute(p: Pending) {
    const self = this
    const handle: RunHandle = {
      runId: p.runId,
      threadId: p.threadId,
      emit: (event, data) => self.emit(p, event, data),
      get canceled() {
        return self.canceled.has(p.runId)
      },
      check() {
        if (self.canceled.has(p.runId)) throw new RunCanceled()
      },
    }
    try {
      await this.opts.db.update(aiRuns).set({ status: "running", startedAt: new Date() }).where(eq(aiRuns.id, p.runId))
      await this.emit(p, "run", { runId: p.runId, status: "running", purpose: p.purpose })
      await p.job(handle)
      await this.finish(p, this.canceled.has(p.runId) ? "canceled" : "done", null)
    } catch (err) {
      if (err instanceof RunCanceled) await this.finish(p, "canceled", null).catch(() => {})
      else {
        this.opts.log(`Corrida ${p.runId} falló: ${(err as Error).stack ?? err}`)
        await this.finish(p, "failed", "No pude terminar. Vuelve a intentarlo.").catch(() => {})
      }
    }
  }
}
