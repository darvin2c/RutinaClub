/**
 * SSE de un hilo de IA (docs/API-IA.md §4.6): `ready`, reenvío desde `Last-Event-ID`, lo que llega en vivo y latidos.
 * Lo usan `GET /api/ai/threads/:id/stream` (el equipo) y `GET /api/me/coach/stream` (el usuario directo).
 */
import { aiRunEvents } from "@easygym/db"
import { and, asc, eq, gt } from "drizzle-orm"
import type { Context } from "hono"
import { streamSSE } from "hono/streaming"
import type { Deps } from "../deps"
import { activeRun } from "../services/ai-threads"
import type { AppEnv } from "./context"

export type SseSend = (event: string, data: unknown, id?: string) => Promise<void>

export function threadSse(
  c: Context<AppEnv>,
  deps: Deps,
  o: {
    threadId: string
    /** Estado actual cuando los eventos de la corrida pedida ya se borraron. */
    snapshot: (send: SseSend) => Promise<void>
    /** Se revisa en cada latido: si ya no puede ver el hilo, se cierra. */
    allowed: () => Promise<boolean>
  },
) {
  const lastEventId = c.req.header("last-event-id") || c.req.query("lastEventId") || null
  c.header("Cache-Control", "no-cache, no-transform")
  c.header("X-Accel-Buffering", "no")
  return streamSSE(c, async (stream) => {
    let open = true
    /** Última `seq` enviada por corrida: lo que llega en vivo y ya se reenvió desde la base no se repite. */
    const sent = new Map<string, number>()
    const send: SseSend = async (event, data, id) => {
      if (!open) return
      if (id) {
        const [runId, seqText] = id.split(":")
        const seq = Number(seqText)
        if ((sent.get(runId as string) ?? 0) >= seq) return
        sent.set(runId as string, seq)
      }
      await stream.writeSSE({ event, data: JSON.stringify(data), ...(id ? { id } : {}) }).catch(() => {
        open = false
      })
    }
    const buffered: { event: string; data: unknown; id?: string }[] = []
    let replaying = true
    const unsubscribe = deps.aiRuns.subscribe(o.threadId, (e) => {
      if (replaying) buffered.push(e)
      else void send(e.event, e.data, e.id)
    })
    stream.onAbort(() => {
      open = false
      unsubscribe()
    })
    try {
      const run = await activeRun(deps, o.threadId)
      await stream.writeSSE({
        event: "ready",
        data: JSON.stringify({ threadId: o.threadId, activeRunId: run?.id ?? null }),
        retry: 3000,
      })
      // Reenvío: desde Last-Event-ID de esa corrida; o, sin él, lo que va de la corrida en curso.
      const [fromRun, fromSeq] = lastEventId?.includes(":") ? lastEventId.split(":") : [run?.id, "0"]
      if (fromRun) {
        const events = await deps.db
          .select()
          .from(aiRunEvents)
          .where(and(eq(aiRunEvents.runId, fromRun), gt(aiRunEvents.seq, Number(fromSeq) || 0)))
          .orderBy(asc(aiRunEvents.seq))
        if (events.length === 0 && lastEventId) await o.snapshot(send)
        for (const e of events) await send(e.event, e.data, `${e.runId}:${e.seq}`)
      }
      replaying = false
      for (const e of buffered.splice(0)) await send(e.event, e.data, e.id)
      while (open) {
        await stream.sleep(deps.config.sseHeartbeatMs)
        if (!open) break
        if (!(await o.allowed())) {
          await send("closed", { message: "Ya no tienes acceso a este hilo." })
          break
        }
        await stream.write(": latido\n\n").catch(() => {
          open = false
        })
      }
    } finally {
      open = false
      unsubscribe()
    }
  })
}
