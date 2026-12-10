import { clients, files, memberships, orgs } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import type { Deps } from "../deps"
import { type AppEnv, requireAuth } from "../lib/context"
import { notFound } from "../lib/http"

/**
 * Archivos privados: se sirven con la misma autenticación. La organización sale del archivo
 * (no de `X-Org-Id`, que un `<img>` no puede enviar) y se verifica la membresía y el acceso al cliente.
 */
export function fileRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.get("/files/:key{.+}", requireAuth(deps), async (c) => {
    const key = c.req.param("key")
    const u = c.get("user")
    const [f] = await deps.db.select().from(files).where(eq(files.key, key))
    if (!f) throw notFound("No encontramos el archivo.")
    const [m] = await deps.db
      .select({ role: memberships.role, staffSeesAll: orgs.staffSeesAllClients })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .where(and(eq(memberships.orgId, f.orgId), eq(memberships.userId, u.id)))
    if (!m) throw notFound("No encontramos el archivo.")
    if (f.clientId) {
      let allowed =
        f.clientId === u.id || m.role === "owner" || m.role === "admin" || (m.role !== "client" && m.staffSeesAll)
      if (!allowed && m.role !== "client") {
        const [cl] = await deps.db
          .select()
          .from(clients)
          .where(and(eq(clients.orgId, f.orgId), eq(clients.userId, f.clientId)))
        allowed = !!cl && (cl.trainerId === u.id || cl.nutritionistId === u.id)
      }
      if (!allowed) throw notFound("No encontramos el archivo.")
    }
    const data = await deps.storage.get(key)
    if (!data) throw notFound("No encontramos el archivo.")
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      "content-type": f.contentType,
      "cache-control": "private, max-age=3600",
    })
  })
  return r
}
