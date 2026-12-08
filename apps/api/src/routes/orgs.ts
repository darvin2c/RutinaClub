import { clients, files, memberships, normalizeTimezone, orgs, todayInZone, user } from "@easygym/db"
import { normalizeBrandColor } from "@easygym/shared"
import type { MeResponse } from "@easygym/shared/api-types"
import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { uuidv7 } from "uuidv7"
import { z } from "zod"
import { normalizeLogo } from "../ai/image"
import type { Deps } from "../deps"
import { isClientActive } from "../lib/access"
import { type AppEnv, requireAuth, requireOrg, requireRole } from "../lib/context"
import { body, invalid, notFound } from "../lib/http"
import { orgOut, personOut } from "../lib/serialize"
import { readImageFile } from "../lib/upload"

export function orgRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  r.get("/me", auth, async (c) => {
    const u = c.get("user")
    const rows = await deps.db
      .select({ org: orgs, role: memberships.role, client: clients })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .leftJoin(clients, and(eq(clients.orgId, memberships.orgId), eq(clients.userId, memberships.userId)))
      .where(eq(memberships.userId, u.id))
      .orderBy(memberships.createdAt)
    const out: MeResponse = {
      user: personOut(u),
      memberships: rows.map((m) => ({
        org: orgOut(m.org, deps.config),
        role: m.role,
        clientStatus:
          m.role === "client" && m.client
            ? isClientActive(m.client, todayInZone(m.org.timezone))
              ? "active"
              : "inactive"
            : null,
      })),
    }
    return c.json(out)
  })

  r.patch("/me", auth, async (c) => {
    const input = await body(
      c,
      z.object({
        name: z.string().trim().min(1).max(120).optional(),
        phone: z
          .string()
          .trim()
          .max(30)
          .regex(/^\+?[0-9 ()-]*$/, "Solo números, espacios y +")
          .nullable()
          .optional(),
      }),
    )
    const u = c.get("user")
    const patch: Partial<typeof user.$inferInsert> = {}
    if (input.name !== undefined) patch.name = input.name
    if (input.phone !== undefined) patch.phone = input.phone || null
    const [row] = Object.keys(patch).length
      ? await deps.db.update(user).set(patch).where(eq(user.id, u.id)).returning()
      : await deps.db.select().from(user).where(eq(user.id, u.id))
    return c.json(personOut(row ?? u))
  })

  r.post("/orgs", auth, async (c) => {
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(120), kind: z.enum(["gym", "trainer"]) }))
    const u = c.get("user")
    const created = await deps.db.transaction(async (tx) => {
      const [o] = await tx.insert(orgs).values({ name: input.name, kind: input.kind }).returning()
      await tx.insert(memberships).values({ orgId: (o as typeof orgs.$inferSelect).id, userId: u.id, role: "owner" })
      return o as typeof orgs.$inferSelect
    })
    return c.json(orgOut(created, deps.config), 201)
  })

  r.get("/orgs/current", auth, org, (c) => c.json(orgOut(c.get("ctx").org, deps.config)))

  r.patch("/orgs/current", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner", "admin"], "Solo el dueño o un administrador cambia los ajustes.")
    const input = await body(
      c,
      z.object({
        name: z.string().trim().min(1).max(120).optional(),
        timezone: z.string().optional(),
        staffSeesAllClients: z.boolean().optional(),
        dailyPhotoLimit: z.number().int().min(0).max(50).optional(),
        brandColor: z.string().optional(),
        appTheme: z.enum(["light", "dark"]).optional(),
      }),
    )
    const patch: Partial<typeof orgs.$inferInsert> = {}
    if (input.name !== undefined) patch.name = input.name
    if (input.staffSeesAllClients !== undefined) patch.staffSeesAllClients = input.staffSeesAllClients
    if (input.dailyPhotoLimit !== undefined) patch.dailyPhotoLimit = input.dailyPhotoLimit
    if (input.appTheme !== undefined) patch.appTheme = input.appTheme
    if (input.timezone !== undefined) {
      const tz = normalizeTimezone(input.timezone)
      if (!tz) throw invalid("Zona horaria no válida.", [{ path: "timezone", message: "Zona horaria no válida" }])
      patch.timezone = tz
    }
    if (input.brandColor !== undefined) {
      const color = normalizeBrandColor(input.brandColor)
      if (!color)
        throw invalid("El color debe ser un hex como #2563eb.", [{ path: "brandColor", message: "Color no válido" }])
      patch.brandColor = color
    }
    const [row] = Object.keys(patch).length
      ? await deps.db.update(orgs).set(patch).where(eq(orgs.id, ctx.org.id)).returning()
      : [ctx.org]
    return c.json(orgOut(row ?? ctx.org, deps.config))
  })

  r.post("/orgs/current/logo", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner", "admin"])
    const form = await c.req.formData().catch(() => null)
    const raw = await readImageFile(form?.get("file"), deps.config.maxUploadBytes)
    const png = await normalizeLogo(raw)
    const key = `logos/${ctx.org.id}/${uuidv7()}.png`
    await deps.storage.put(key, png, "image/png")
    await deps.db
      .insert(files)
      .values({ key, orgId: ctx.org.id, kind: "logo", contentType: "image/png", size: png.length })
    const old = ctx.org.logoKey
    const [row] = await deps.db.update(orgs).set({ logoKey: key }).where(eq(orgs.id, ctx.org.id)).returning()
    if (old) await removeFile(deps, old)
    return c.json(orgOut(row ?? ctx.org, deps.config))
  })

  r.delete("/orgs/current/logo", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner", "admin"])
    const old = ctx.org.logoKey
    const [row] = await deps.db.update(orgs).set({ logoKey: null }).where(eq(orgs.id, ctx.org.id)).returning()
    if (old) await removeFile(deps, old)
    return c.json(orgOut(row ?? ctx.org, deps.config))
  })

  // Logo público (para la pantalla de invitación, correos y la app antes de entrar).
  r.get("/public/logos/:key{.+}", async (c) => {
    const key = c.req.param("key")
    const [f] = await deps.db
      .select()
      .from(files)
      .where(and(eq(files.key, key), eq(files.kind, "logo")))
    const data = f ? await deps.storage.get(key) : null
    if (!f || !data) throw notFound("No encontramos el logo.")
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      "content-type": f.contentType,
      "cache-control": "public, max-age=86400, immutable",
    })
  })

  return r
}

async function removeFile(deps: Deps, key: string) {
  await deps.db.delete(files).where(eq(files.key, key))
  await deps.storage.delete(key)
}
