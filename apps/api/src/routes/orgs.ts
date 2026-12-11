import {
  clients,
  diets,
  files,
  foodLogs,
  memberships,
  normalizeTimezone,
  orgs,
  proProfiles,
  routines,
  todayInZone,
  user,
  workouts,
} from "@easygym/db"
import { normalizeBrandColor } from "@easygym/shared"
import type { MeResponse } from "@easygym/shared/api-types"
import { and, eq, inArray, ne } from "drizzle-orm"
import { Hono } from "hono"
import { uuidv7 } from "uuidv7"
import { z } from "zod"
import { normalizeAvatar, normalizeLogo } from "../ai/image"
import type { Deps } from "../deps"
import { isClientActive } from "../lib/access"
import { avatarKey, avatarUrl, isAvatarFile, removeAvatar } from "../lib/avatar"
import { type AppEnv, requireAuth, requireOrg, requireRole } from "../lib/context"
import { body, invalid, notFound } from "../lib/http"
import { orgOut, personOut } from "../lib/serialize"
import { readImageFile } from "../lib/upload"
import { orgDeletedMail } from "../mail/templates"
import { returnToPersonal } from "../services/hire"
import { meProfileExtras } from "./profile"

export function orgRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  r.get("/me", auth, async (c) => {
    const u = c.get("user")
    const rows = await deps.db
      .select({ org: orgs, role: memberships.role, disciplines: memberships.disciplines, client: clients })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .leftJoin(clients, and(eq(clients.orgId, memberships.orgId), eq(clients.userId, memberships.userId)))
      .where(eq(memberships.userId, u.id))
      .orderBy(memberships.createdAt)
    const extras = await meProfileExtras(
      deps,
      u.id,
      rows.some((m) => m.org.kind === "personal"),
    )
    const out: MeResponse = {
      user: { ...personOut(u), emailVerified: u.emailVerified },
      ...extras,
      // Todas las membresías: equipo y cliente (una misma persona puede estar en varios espacios).
      memberships: rows.map((m) => ({
        org: orgOut(m.org, deps.config),
        role: m.role,
        disciplines: m.disciplines,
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

  // Foto de perfil (multipart `file`): cuadrada de 512 px. Reemplaza la anterior.
  r.put("/me/photo", auth, async (c) => {
    const u = c.get("user")
    const form = await c.req.formData().catch(() => null)
    const jpeg = await normalizeAvatar(await readImageFile(form?.get("file"), deps.config.maxUploadBytes))
    const key = avatarKey(u.id, `${uuidv7()}.jpg`)
    await deps.storage.put(key, jpeg, "image/jpeg")
    const [before] = await deps.db.select({ image: user.image }).from(user).where(eq(user.id, u.id))
    const [row] = await deps.db
      .update(user)
      .set({ image: avatarUrl(deps.config, key) })
      .where(eq(user.id, u.id))
      .returning()
    await removeAvatar(deps.storage, before?.image)
    return c.json(personOut(row ?? u))
  })

  r.delete("/me/photo", auth, async (c) => {
    const u = c.get("user")
    const [before] = await deps.db.select({ image: user.image }).from(user).where(eq(user.id, u.id))
    const [row] = await deps.db.update(user).set({ image: null }).where(eq(user.id, u.id)).returning()
    await removeAvatar(deps.storage, before?.image)
    return c.json(personOut(row ?? u))
  })

  // La foto la ve la persona y quien comparte alguna organización con ella.
  r.get("/avatars/:userId/:file", auth, async (c) => {
    const { userId, file } = c.req.param()
    if (!isAvatarFile(file)) throw notFound("No encontramos la foto.")
    const me = c.get("user")
    if (userId !== me.id) {
      const mine = deps.db.select({ orgId: memberships.orgId }).from(memberships).where(eq(memberships.userId, me.id))
      const [shared] = await deps.db
        .select({ orgId: memberships.orgId })
        .from(memberships)
        .where(and(eq(memberships.userId, userId), inArray(memberships.orgId, mine)))
        .limit(1)
      if (!shared) throw notFound("No encontramos la foto.")
    }
    const data = await deps.storage.get(avatarKey(userId, file))
    if (!data) throw notFound("No encontramos la foto.")
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      "content-type": "image/jpeg",
      // Cada foto nueva tiene otra URL: la misma nunca cambia.
      "cache-control": "private, max-age=31536000, immutable",
    })
  })

  // Obsoleta: usa /api/onboarding/professional o /api/onboarding/gym (docs/API-IA.md §2.2). Se quita en la fase 5.
  r.post("/orgs", auth, async (c) => {
    c.header("Deprecation", "true")
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(120), kind: z.enum(["gym", "trainer"]) }))
    const u = c.get("user")
    const created = await deps.db.transaction(async (tx) => {
      const [o] = await tx.insert(orgs).values({ name: input.name, kind: input.kind }).returning()
      await tx.insert(memberships).values({
        orgId: (o as typeof orgs.$inferSelect).id,
        userId: u.id,
        role: "owner",
        disciplines: ["training", "nutrition"],
      })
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
        district: z.string().trim().max(80).nullable().optional(),
        catalogEnabled: z.boolean().optional(),
        autoApproveEquipmentSwaps: z.boolean().optional(),
      }),
    )
    const patch: Partial<typeof orgs.$inferInsert> = {}
    if (input.district !== undefined) patch.district = input.district || null
    if (input.catalogEnabled !== undefined) patch.catalogEnabled = input.catalogEnabled
    if (input.autoApproveEquipmentSwaps !== undefined) patch.autoApproveEquipmentSwaps = input.autoApproveEquipmentSwaps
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
        throw invalid("El color debe ser un hex como #ff5a1f.", [{ path: "brandColor", message: "Color no válido" }])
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

  // Pasar la organización a otra persona del equipo: ella queda como dueña y quien la pasa, como administrador.
  r.post("/orgs/current/transfer", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner"], "Solo el dueño puede pasar la organización a otra persona.")
    const input = await body(c, z.object({ userId: z.string().min(1, "Elige a la persona.") }))
    if (input.userId === ctx.user.id) throw invalid("Elige a otra persona del equipo.")
    const [target] = await deps.db
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, input.userId)))
    if (!target || target.role === "client")
      throw notFound("No encontramos a esa persona en el equipo. Solo se pasa a alguien del equipo, no a un cliente.")
    await deps.db.transaction(async (tx) => {
      await tx
        .update(memberships)
        .set({ role: "owner" })
        .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, input.userId)))
      await tx
        .update(memberships)
        .set({ role: "admin" })
        .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, ctx.user.id)))
    })
    return c.json({ ok: true })
  })

  // Eliminar la organización con todos sus datos. Pide escribir el nombre exacto.
  r.delete("/orgs/current", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner"], "Solo el dueño puede eliminar la organización.")
    const input = await body(c, z.object({ confirmName: z.string().max(200) }))
    if (input.confirmName.trim() !== ctx.org.name)
      throw invalid("Escribe el nombre exacto de la organización para confirmar.", [
        { path: "confirmName", message: "No coincide" },
      ])
    const people = await deps.db
      .select({ email: user.email, name: user.name, deletedAt: user.deletedAt })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.orgId, ctx.org.id), ne(memberships.userId, ctx.user.id)))
    const keys = (await deps.db.select({ key: files.key }).from(files).where(eq(files.orgId, ctx.org.id))).map(
      (f) => f.key,
    )
    // Quien llegó desde el catálogo vuelve a su espacio personal con una copia de su historial, antes del borrado.
    const members = await deps.db.select({ userId: clients.userId }).from(clients).where(eq(clients.orgId, ctx.org.id))
    for (const m of members)
      await returnToPersonal(deps, m.userId, ctx.org).catch((err: Error) =>
        deps.log(`No se pudo devolver a ${m.userId} a su espacio personal: ${err.message}`),
      )
    // Quien recibía clientes del catálogo en este espacio deja de recibirlos (§17.3) hasta elegir otro.
    await deps.db.update(proProfiles).set({ acceptsClients: false }).where(eq(proProfiles.hireOrgId, ctx.org.id))
    // Todo lo de la organización cuelga de `orgs` con borrado en cascada.
    // Primero lo que apunta a ejercicios y alimentos propios del espacio (sus llaves no van en cascada y la cascada
    // de `orgs` no garantiza el orden): entrenamientos y comidas, y los planes con sus filas.
    await deps.db.transaction(async (tx) => {
      await tx.delete(workouts).where(eq(workouts.orgId, ctx.org.id))
      await tx.delete(foodLogs).where(eq(foodLogs.orgId, ctx.org.id))
      await tx.delete(routines).where(eq(routines.orgId, ctx.org.id))
      await tx.delete(diets).where(eq(diets.orgId, ctx.org.id))
      await tx.delete(orgs).where(eq(orgs.id, ctx.org.id))
    })
    for (const key of keys) await deps.storage.delete(key).catch(() => {})
    for (const p of people.filter((x) => !x.deletedAt))
      await deps.mailer
        .send(orgDeletedMail({ to: p.email, name: p.name, orgName: ctx.org.name, link: deps.config.webOrigin }))
        .catch((err: Error) => deps.log(`No se pudo avisar a ${p.email}: ${err.message}`))
    deps.log(`Organización eliminada: ${ctx.org.id} (${people.length} personas avisadas)`)
    return c.body(null, 204)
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
