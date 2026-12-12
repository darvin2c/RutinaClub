import { clientInjuries, clients, memberships, orgs, riskSignals, todayInZone } from "@easygym/db"
import type { ProfileAnswersResult } from "@easygym/shared/api-ia-types"
import { and, eq, isNull } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { getAccessibleClient, isClientActive } from "../lib/access"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import { body, forbidden, HttpError, notFound, query } from "../lib/http"
import { resolveJoint } from "../services/coach"
import {
  addInjuriesFromAnswers,
  addInjury,
  answersToChanges,
  attestClearance,
  clearanceOf,
  getProfile,
  injuryInputSchema,
  latestParq,
  PARQ_SHORT,
  parqSchema,
  patchProfile,
  profileHistory,
  profilePatchSchema,
  profileSteps,
  riskOut,
  saveParq,
  updateInjury,
} from "../services/profile"
import { staffOfClient } from "../services/recipients"

/** Zona para lo que es de la persona y no de un espacio. */
const PERSON_TZ = "America/Lima"

/** Campos que el profesional le puede pedir al cliente con «Le pregunto». */
const ASKABLE = [
  "goal",
  "level",
  "injuries",
  "equipment",
  "daysPerWeek",
  "sessionMinutes",
  "allergies",
  "foodStyle",
  "heightCm",
  "weightKg",
  "birthDate",
  "sex",
] as const
const FIELD_LABELS: Record<(typeof ASKABLE)[number], string> = {
  goal: "tu objetivo",
  level: "cuánto has entrenado",
  injuries: "lesiones o molestias",
  equipment: "dónde entrenas",
  daysPerWeek: "cuántos días entrenas",
  sessionMinutes: "cuánto tiempo tienes",
  allergies: "alergias",
  foodStyle: "cómo comes",
  heightCm: "tu talla",
  weightKg: "tu peso",
  birthDate: "tu fecha de nacimiento",
  sex: "tu sexo",
}

function requireStaff(ctx: OrgCtx) {
  if (ctx.role === "client") throw forbidden("Solo el equipo ve la ficha de otros.")
}

export function profileRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  // ── La persona: su propia ficha ─────────────────────────────────────────

  r.get("/me/profile", auth, async (c) => c.json(await getProfile(deps.db, c.get("user").id, PERSON_TZ)))

  r.patch("/me/profile", auth, async (c) => {
    const u = c.get("user")
    const input = await body(c, profilePatchSchema)
    await patchProfile(deps.db, u.id, input, { userId: u.id, source: "cliente" })
    return c.json(await getProfile(deps.db, u.id, PERSON_TZ))
  })

  r.get("/me/profile/questions", auth, (c) => {
    const { context } = query(c, z.object({ context: z.enum(["invited", "direct"]).default("invited") }))
    return c.json(profileSteps(context))
  })

  r.put("/me/profile/answers", auth, async (c) => {
    const u = c.get("user")
    const input = await body(
      c,
      z.object({ stepKey: z.string().min(1).max(40), answers: z.record(z.string(), z.unknown()) }),
    )
    const { patch, injuries, parq } = answersToChanges(input.stepKey, input.answers)
    await patchProfile(deps.db, u.id, patch, { userId: u.id, source: "cliente" })
    await addInjuriesFromAnswers(deps.db, u.id, injuries, { userId: u.id, source: "cliente" })
    if (parq) await saveParq(deps.db, u.id, parq)
    // ¿Qué contexto sigue? El directo (tiene espacio `personal`) responde el PAR-Q; el invitado no.
    const [personal] = await deps.db
      .select({ id: orgs.id })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .where(and(eq(memberships.userId, u.id), eq(orgs.kind, "personal")))
    const steps = profileSteps(personal ? "direct" : "invited")
    const at = steps.findIndex((s) => s.key === input.stepKey)
    const out: ProfileAnswersResult = {
      profile: await getProfile(deps.db, u.id, PERSON_TZ),
      next: at >= 0 ? (steps[at + 1]?.key ?? null) : null,
    }
    return c.json(out)
  })

  r.post("/me/injuries", auth, async (c) => {
    const u = c.get("user")
    const input = await body(c, injuryInputSchema)
    await addInjury(deps.db, u.id, input, { userId: u.id, source: "cliente" })
    return c.json(await getProfile(deps.db, u.id, PERSON_TZ), 201)
  })

  r.patch("/me/injuries/:id", auth, async (c) => {
    const u = c.get("user")
    const input = await body(
      c,
      z.object({
        status: z.enum(["activa", "resuelta"]).optional(),
        description: z.string().trim().min(1).max(300).optional(),
      }),
    )
    // La que confirmó su profesional solo la da por resuelta él: la persona se lo cuenta.
    if (input.status === "resuelta") {
      const [current] = await deps.db
        .select({ confirmedBy: clientInjuries.confirmedBy, status: clientInjuries.status })
        .from(clientInjuries)
        .where(and(eq(clientInjuries.id, c.req.param("id")), eq(clientInjuries.userId, u.id)))
      if (current?.status === "activa" && current.confirmedBy && current.confirmedBy !== u.id)
        throw new HttpError("forbidden", "Esta la confirmó tu profesional: cuéntale que ya no te molesta.", {
          reason: "INJURY_CONFIRMED",
        })
    }
    const row = await updateInjury(deps.db, u.id, c.req.param("id"), input, { userId: u.id, source: "cliente" })
    if (!row) throw notFound("No encontramos esa molestia.")
    // §8.4: al marcarla resuelta, lo que el entrenador IA pausó por esa zona vuelve (con una serie menos).
    if (input.status === "resuelta" && row.joint !== "otra") await resolveJoint(deps, u.id, row.joint)
    return c.json(await getProfile(deps.db, u.id, PERSON_TZ))
  })

  r.put("/me/parq", auth, async (c) => {
    const u = c.get("user")
    const answers = await body(c, parqSchema)
    const { row, added } = await saveParq(deps.db, u.id, answers)
    // Un «sí» nuevo le llega al equipo de cada espacio donde entrena (como una señal de alarma): revisa su plan.
    if (added.length) {
      const rows = await deps.db
        .select({ client: clients, org: orgs })
        .from(clients)
        .innerJoin(orgs, eq(orgs.id, clients.orgId))
        .where(eq(clients.userId, u.id))
      const first = u.name.split(" ")[0]
      const what = added.map((k) => PARQ_SHORT[k])
      const list = what.length > 1 ? `${what.slice(0, -1).join(", ")} y ${what.at(-1)}` : what[0]
      for (const { client, org } of rows) {
        if (org.kind === "personal" || !isClientActive(client, todayInZone(org.timezone))) continue
        const staff = await staffOfClient(deps.db, org.id, client)
        if (!staff.length) continue
        deps.notifier.emit({
          userIds: staff,
          orgId: org.id,
          kind: "risk_flag",
          category: "always",
          title: `${first} actualizó su salud`,
          body: `Ahora marcó ${list}. Revisa su plan antes de su próximo entreno; no se ajustó nada solo.`,
          data: { clientId: u.id, sourceType: "parq", sourceRefId: row.id },
        })
      }
    }
    return c.json(clearanceOf(row, PERSON_TZ))
  })

  r.post("/me/clearance/attest", auth, async (c) => {
    const u = c.get("user")
    await body(c, z.object({ confirm: z.literal(true) }))
    const row = await attestClearance(deps.db, u.id)
    return c.json(clearanceOf(row, PERSON_TZ))
  })

  // ── El equipo: la ficha de un cliente 🏢 ────────────────────────────────

  r.get("/clients/:userId/profile", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireStaff(ctx)
    const client = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    return c.json(await getProfile(deps.db, client.userId, ctx.org.timezone))
  })

  r.patch("/clients/:userId/profile", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireStaff(ctx)
    const client = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const input = await body(c, profilePatchSchema)
    await patchProfile(deps.db, client.userId, input, { userId: ctx.user.id, source: "profesional" })
    return c.json(await getProfile(deps.db, client.userId, ctx.org.timezone))
  })

  r.get("/clients/:userId/profile/history", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireStaff(ctx)
    const client = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const { field } = query(c, z.object({ field: z.string().max(40).optional() }))
    return c.json(await profileHistory(deps.db, client.userId, ctx.org.timezone, field))
  })

  r.post("/clients/:userId/injuries", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireStaff(ctx)
    const client = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const input = await body(c, injuryInputSchema)
    await addInjury(deps.db, client.userId, input, { userId: ctx.user.id, source: "profesional" })
    return c.json(await getProfile(deps.db, client.userId, ctx.org.timezone), 201)
  })

  r.patch("/clients/:userId/injuries/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireStaff(ctx)
    const client = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const input = await body(
      c,
      z.object({
        status: z.enum(["activa", "resuelta"]).optional(),
        description: z.string().trim().min(1).max(300).optional(),
        confirm: z.boolean().optional(),
      }),
    )
    const row = await updateInjury(deps.db, client.userId, c.req.param("id"), input, {
      userId: ctx.user.id,
      source: "profesional",
    })
    if (!row) throw notFound("No encontramos esa molestia.")
    return c.json(await getProfile(deps.db, client.userId, ctx.org.timezone))
  })

  r.post("/clients/:userId/profile/ask", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireStaff(ctx)
    const client = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const input = await body(
      c,
      z.object({
        fields: z.array(z.enum(ASKABLE)).min(1).max(ASKABLE.length),
        note: z.string().trim().max(300).optional(),
      }),
    )
    const what = input.fields.map((f) => FIELD_LABELS[f])
    const list = what.length > 1 ? `${what.slice(0, -1).join(", ")} y ${what.at(-1)}` : what[0]
    const first = ctx.user.name.split(" ")[0] || ctx.user.name
    await deps.notifier.send({
      userIds: [client.userId],
      orgId: ctx.org.id,
      kind: "profile_requested",
      category: "plan",
      title: `${first} necesita saber algo más`,
      body: input.note || `Cuéntale ${list} para armar tu plan.`,
      data: { fields: input.fields.join(","), requestedBy: ctx.user.id },
    })
    return c.json({ ok: true }, 202)
  })

  r.post("/clients/:userId/risk-signals/:id/close", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireStaff(ctx)
    const client = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const input = await body(c, z.object({ note: z.string().trim().min(1).max(300) }))
    const [row] = await deps.db
      .update(riskSignals)
      .set({ closedAt: new Date(), closedBy: ctx.user.id, closeNote: input.note })
      .where(
        and(eq(riskSignals.id, c.req.param("id")), eq(riskSignals.userId, client.userId), isNull(riskSignals.closedAt)),
      )
      .returning()
    if (!row) throw notFound("No encontramos esa señal abierta.")
    return c.json(riskOut(row, new Map([[ctx.user.id, ctx.user.name]]), ctx.org.timezone))
  })

  return r
}

/** Para `GET /api/me`: el avance de la ficha y el PAR-Q de quien tiene espacio `personal`. */
export async function meProfileExtras(deps: Deps, userId: string, hasPersonal: boolean) {
  const profile = await getProfile(deps.db, userId, PERSON_TZ)
  const clearance = hasPersonal ? clearanceOf(await latestParq(deps.db, userId), PERSON_TZ) : null
  const [asClient] = await deps.db
    .select({ orgId: clients.orgId })
    .from(clients)
    .where(and(eq(clients.userId, userId), eq(clients.status, "active")))
    .limit(1)
  return {
    profileComplete: profile.completeness,
    clearance,
    // Cliente en algún espacio con la ficha sin lo mínimo para la IA.
    pendingProfileQuestions: !!asClient && profile.completeness < 50,
  }
}
