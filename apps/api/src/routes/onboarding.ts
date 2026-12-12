import { clients, DISCIPLINES, memberships, orgs } from "@easygym/db"
import { normalizeBrandColor } from "@easygym/shared"
import type { OnboardingDirectResult, OnboardingResult } from "@easygym/shared/api-ia-types"
import { DISTRICTS, districtKey } from "@easygym/shared/districts"
import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { type AppEnv, requireAuth } from "../lib/context"
import { body, conflict, invalid } from "../lib/http"
import { orgOut } from "../lib/serialize"
import { trialFrom } from "../services/coach"
import {
  addInjuriesFromAnswers,
  clearanceOf,
  getProfile,
  injuryInputSchema,
  parqSchema,
  patchProfile,
  profilePatchSchema,
  saveParq,
} from "../services/profile"
import { forgetUseOf, markUse } from "../services/usage"

type OrgRow = typeof orgs.$inferSelect

/** Registro por camino (docs/API-IA.md §2.2). La cuenta ya existe (Better Auth); aquí se crea el espacio. */
export function onboardingRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)

  // «Soy entrenador o nutricionista»: su espacio independiente, donde es dueño y trabaja.
  r.post("/onboarding/professional", auth, async (c) => {
    const u = c.get("user")
    const input = await body(
      c,
      z.object({
        spaceName: z.string().trim().min(1).max(120),
        disciplines: z.array(z.enum(DISCIPLINES)).min(1).max(2),
        brandColor: z.string().optional(),
      }),
    )
    let brandColor: string | undefined
    if (input.brandColor !== undefined) {
      const color = normalizeBrandColor(input.brandColor)
      if (!color) throw invalid("Ese color no es válido.", { brandColor: "Usa un color como #ff5a1f" })
      brandColor = color
    }
    const created = await deps.db.transaction(async (tx) => {
      const [o] = await tx
        .insert(orgs)
        .values({ name: input.spaceName, kind: "trainer", ...(brandColor ? { brandColor } : {}) })
        .returning()
      const row = o as OrgRow
      await tx
        .insert(memberships)
        .values({ orgId: row.id, userId: u.id, role: "owner", disciplines: [...new Set(input.disciplines)] })
      return row
    })
    const out: OnboardingResult = { org: orgOut(created, deps.config) }
    return c.json(out, 201)
  })

  // «Tengo un gym»: la organización. El dueño también puede armar planes en la app.
  r.post("/onboarding/gym", auth, async (c) => {
    const u = c.get("user")
    const input = await body(
      c,
      z.object({
        name: z.string().trim().min(1).max(120),
        district: z.string().trim().min(1).max(80),
        // Ya no se pide (no se usaba): se acepta y se ignora mientras la app lo siga mandando.
        teamSize: z.string().optional(),
        brandColor: z.string().optional(),
      }),
    )
    let brandColor: string | undefined
    if (input.brandColor !== undefined) {
      const color = normalizeBrandColor(input.brandColor)
      if (!color) throw invalid("Ese color no es válido.", { brandColor: "Usa un color como #ff5a1f" })
      brandColor = color
    }
    // Un distrito de Lima que reconocemos («surco», «SJL») se guarda con su nombre: así sirve para la cercanía del
    // catálogo. Uno que no (otra ciudad), tal cual lo escribió.
    const key = districtKey(input.district)
    const district = key ? DISTRICTS[key].name : input.district
    const created = await deps.db.transaction(async (tx) => {
      const [o] = await tx
        .insert(orgs)
        .values({ name: input.name, kind: "gym", district, ...(brandColor ? { brandColor } : {}) })
        .returning()
      const row = o as OrgRow
      await tx
        .insert(memberships)
        .values({ orgId: row.id, userId: u.id, role: "owner", disciplines: ["training", "nutrition"] })
      return row
    })
    const out: OnboardingResult = { org: orgOut(created, deps.config) }
    return c.json(out, 201)
  })

  // «Quiero entrenar por mi cuenta»: su espacio `personal` (D15), la ficha y el PAR-Q. No genera el plan.
  r.post("/onboarding/direct", auth, async (c) => {
    const u = c.get("user")
    const input = await body(
      c,
      z.object({
        profile: profilePatchSchema.and(z.object({ injuries: z.array(injuryInputSchema).max(8).optional() })),
        parq: parqSchema,
      }),
    )
    const [existing] = await deps.db
      .select({ id: orgs.id })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .where(and(eq(memberships.userId, u.id), eq(orgs.kind, "personal")))
    if (existing) throw conflict("Ya tienes tu espacio para entrenar por tu cuenta.")
    const { injuries, ...patch } = input.profile
    // Primero la ficha (es de la persona y valida, p. ej. la edad): si falla, no queda un espacio a medias
    // que bloquee el reintento con 409. Repetirla es inofensivo.
    await patchProfile(deps.db, u.id, patch, { userId: u.id, source: "cliente" })
    if (injuries?.length) await addInjuriesFromAnswers(deps.db, u.id, injuries, { userId: u.id, source: "cliente" })
    else if (patch.injuriesAnswered === undefined)
      await patchProfile(deps.db, u.id, { injuriesAnswered: true }, { userId: u.id, source: "cliente" })
    const { row: parq } = await saveParq(deps.db, u.id, input.parq)
    const created = await deps.db.transaction(async (tx) => {
      // Su prueba del entrenador IA empieza aquí (la arranca la API, no la app).
      const [o] = await tx
        .insert(orgs)
        .values({ name: u.name, kind: "personal", ...trialFrom(deps.now()) })
        .returning()
      const row = o as OrgRow
      await tx.insert(memberships).values({ orgId: row.id, userId: u.id, role: "client" })
      await tx.insert(clients).values({ orgId: row.id, userId: u.id, status: "active", origin: "direct" })
      return row
    })
    // Crear su espacio ya es usar la app (§10.1).
    forgetUseOf(created.id, u.id)
    await markUse(deps, created, u.id)
    const out: OnboardingDirectResult = {
      org: orgOut(created, deps.config),
      profile: await getProfile(deps.db, u.id, created.timezone),
      clearance: clearanceOf(parq, created.timezone) as OnboardingDirectResult["clearance"],
    }
    return c.json(out, 201)
  })

  return r
}
