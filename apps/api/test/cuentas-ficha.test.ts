import {
  clientAssignments,
  clientInjuries,
  clientProfiles,
  notifications,
  orgs,
  parqResponses,
  riskSignals,
} from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

const NO_PARQ = {
  heart: false,
  chestPain: false,
  dizziness: false,
  bloodPressure: false,
  joints: false,
  pregnancy: false,
}

describe("registro por camino", () => {
  it("profesional independiente: espacio `trainer`, dueño con sus disciplinas", async () => {
    const karla = await env.signUp("pro-karla@test.pe", "Karla Mendoza")
    const bad = await env.request("POST", "/api/onboarding/professional", {
      token: karla.token,
      json: { spaceName: "Coach Karla", disciplines: ["training"], brandColor: "rojo" },
    })
    expect(bad.status).toBe(400)
    const res = await env.request("POST", "/api/onboarding/professional", {
      token: karla.token,
      json: { spaceName: "Coach Karla", disciplines: ["training", "nutrition"], brandColor: "#22aa55" },
    })
    expect(res.status).toBe(201)
    expect(res.data.org).toMatchObject({ name: "Coach Karla", kind: "trainer", catalogEnabled: false })
    expect(res.data.org.brand.color).toBe("#22aa55")
    const me = await env.request("GET", "/api/me", { token: karla.token })
    expect(me.data.memberships).toEqual([
      expect.objectContaining({ role: "owner", disciplines: ["training", "nutrition"], clientStatus: null }),
    ])
    expect(me.data).toMatchObject({ profileComplete: 0, clearance: null, pendingProfileQuestions: false })
  })

  it("gym: con distrito; el dueño puede armar rutinas y dietas", async () => {
    const martin = await env.signUp("gym-martin@test.pe", "Martín Salazar")
    const res = await env.request("POST", "/api/onboarding/gym", {
      token: martin.token,
      // Una app vieja todavía manda teamSize: se acepta y se ignora.
      json: { name: "Gym Titan", district: "Santiago de Surco", teamSize: "4-10" },
    })
    expect(res.status).toBe(201)
    expect(res.data.org).toMatchObject({ kind: "gym", district: "Santiago de Surco" })
    const team = await env.request("GET", "/api/team", { token: martin.token, org: res.data.org.id })
    expect(team.data[0]).toMatchObject({ role: "owner", disciplines: ["training", "nutrition"] })
  })

  it("gym: el color de la marca va en el alta, el distrito se reconoce y POST /api/orgs ya no existe", async () => {
    const rosa = await env.signUp("gym-rosa@test.pe", "Rosa Lima")
    const res = await env.request("POST", "/api/onboarding/gym", {
      token: rosa.token,
      json: { name: "Fuerza Norte", district: "sjl", brandColor: "#0891B2" },
    })
    expect(res.status).toBe(201)
    expect(res.data.org).toMatchObject({ district: "San Juan de Lurigancho", brand: { color: "#0891b2" } })
    // Otra ciudad: tal cual la escribió.
    const otra = await env.request("POST", "/api/onboarding/gym", {
      token: rosa.token,
      json: { name: "Fuerza Arequipa", district: "Cayma, Arequipa" },
    })
    expect(otra.data.org.district).toBe("Cayma, Arequipa")
    const bad = await env.request("POST", "/api/onboarding/gym", {
      token: rosa.token,
      json: { name: "Gym Rojo", district: "Lince", brandColor: "rojo" },
    })
    expect(bad.status).toBe(400)
    const old = await env.request("POST", "/api/orgs", { token: rosa.token, json: { name: "Viejo", kind: "gym" } })
    expect(old.status).toBe(404)
  })

  it("usuario directo: espacio `personal`, ficha con lesión, PAR-Q y nada de invitar", async () => {
    const andrea = await env.signUp("directo-andrea@test.pe", "Andrea Quispe")
    const res = await env.request("POST", "/api/onboarding/direct", {
      token: andrea.token,
      json: {
        profile: {
          goal: "bajar_grasa",
          level: "principiante",
          equipment: { places: ["casa"], items: ["mancuernas", "banda"], notes: "Mancuernas de 4 kg" },
          daysPerWeek: 3,
          sessionMinutes: 40,
          allergies: ["lactosa"],
          foodStyle: ["casa", "taper"],
          foodDislikes: ["hígado", "olluco"],
          heightCm: 160,
          weightKg: 70,
          birthDate: "1995-03-02",
          sex: "f",
          injuries: [{ joint: "rodilla", side: "derecha", description: "Me operé el menisco en 2022" }],
        },
        parq: NO_PARQ,
      },
    })
    expect(res.status).toBe(201)
    expect(res.data.org.kind).toBe("personal")
    expect(res.data.clearance).toEqual({ status: "clear", flags: [], attestedAt: null })
    expect(res.data.profile).toMatchObject({
      goal: "bajar_grasa",
      allergies: ["lactosa"],
      injuriesAnswered: true,
      completeness: 100,
      injuries: [expect.objectContaining({ joint: "rodilla", side: "derecha", source: "cliente", status: "activa" })],
    })
    const me = await env.request("GET", "/api/me", { token: andrea.token })
    expect(me.data.memberships).toEqual([
      expect.objectContaining({
        role: "client",
        clientStatus: "active",
        org: expect.objectContaining({ kind: "personal" }),
      }),
    ])
    expect(me.data.clearance.status).toBe("clear")

    const again = await env.request("POST", "/api/onboarding/direct", {
      token: andrea.token,
      json: { profile: {}, parq: NO_PARQ },
    })
    expect(again.status).toBe(409)

    const invite = await env.request("POST", "/api/invitations", {
      token: andrea.token,
      org: res.data.org.id,
      json: { channel: "link", role: "client", name: "Amiga" },
    })
    expect(invite.status).toBe(403)
  })

  it("PAR-Q con un «sí»: necesita visto bueno, abre señales y se puede declarar", async () => {
    const p = await env.signUp("directo-parq@test.pe", "Rosa Parq")
    const res = await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: { profile: { goal: "energia" }, parq: { ...NO_PARQ, bloodPressure: true, pregnancy: true } },
    })
    expect(res.data.clearance).toMatchObject({ status: "needs_clearance", flags: ["bloodPressure", "pregnancy"] })
    expect(res.data.profile.riskSignals.map((r: { kind: string }) => r.kind).sort()).toEqual(["embarazo", "parq"])
    const bad = await env.request("POST", "/api/me/clearance/attest", { token: p.token, json: { confirm: false } })
    expect(bad.status).toBe(400)
    const ok = await env.request("POST", "/api/me/clearance/attest", { token: p.token, json: { confirm: true } })
    expect(ok.data).toMatchObject({ status: "self_attested", flags: ["bloodPressure", "pregnancy"] })
    expect(ok.data.attestedAt).toBeTruthy()
    // Las marcas siguen como señal de riesgo aunque haya declarado el visto bueno.
    const prof = await env.request("GET", "/api/me/profile", { token: p.token })
    expect(prof.data.riskSignals).toHaveLength(2)
    // Repetir el PAR-Q todo en «no» cierra esas señales.
    const redo = await env.request("PUT", "/api/me/parq", { token: p.token, json: NO_PARQ })
    expect(redo.data.status).toBe("clear")
    expect((await env.request("GET", "/api/me/profile", { token: p.token })).data.riskSignals).toHaveLength(0)
  })

  it("Actualizar mi salud: sin cambios no pasa nada; solo un «sí» nuevo vuelve a pedir el visto bueno", async () => {
    const p = await env.signUp("directo-salud@test.pe", "Elsa Salud")
    await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: { profile: { goal: "energia" }, parq: { ...NO_PARQ, bloodPressure: true } },
    })
    await env.request("POST", "/api/me/clearance/attest", { token: p.token, json: { confirm: true } })
    const signals = async () =>
      (await env.request("GET", "/api/me/profile", { token: p.token })).data.riskSignals.map(
        (r: { id: string }) => r.id,
      )
    const before = await signals()
    // Lo mismo otra vez: sigue con su visto bueno y la misma señal (no es un aviso nuevo).
    const same = await env.request("PUT", "/api/me/parq", { token: p.token, json: { ...NO_PARQ, bloodPressure: true } })
    expect(same.data).toMatchObject({ status: "self_attested", flags: ["bloodPressure"] })
    expect(await signals()).toEqual(before)
    expect((await env.request("POST", "/api/me/coach/plan", { token: p.token })).data?.error?.reason).not.toBe(
      "NEEDS_CLEARANCE",
    )
    // Un «sí» nuevo: vuelve a pedirlo, como en el alta; la señal de antes sigue y se abre otra.
    const more = await env.request("PUT", "/api/me/parq", {
      token: p.token,
      json: { ...NO_PARQ, bloodPressure: true, joints: true },
    })
    expect(more.data).toMatchObject({ status: "needs_clearance", flags: ["bloodPressure", "joints"], attestedAt: null })
    const after = await signals()
    expect(after).toHaveLength(2)
    expect(after).toEqual(expect.arrayContaining(before))
    // Quitar una marca no la desbloquea sola (sigue lo que había) y cierra solo esa señal.
    const fewer = await env.request("PUT", "/api/me/parq", { token: p.token, json: { ...NO_PARQ, joints: true } })
    expect(fewer.data).toMatchObject({ status: "needs_clearance", flags: ["joints"] })
    expect(await signals()).toHaveLength(1)
  })

  it("Actualizar mi salud: un «sí» nuevo le avisa a su profesional; sin cambios, nada", async () => {
    const owner = await env.signUp("salud-owner@test.pe", "Olga Dueña")
    const orgId = (await env.createOrg(owner.token, "Gym Salud")).id
    const trainer = await env.join(owner.token, orgId, "salud-trainer@test.pe", "trainer")
    const tomas = await env.join(
      owner.token,
      orgId,
      "salud-tomas@test.pe",
      "client",
      await env.signUp("salud-tomas@test.pe", "Tomás Ruiz"),
    )
    await env.request("PATCH", `/api/clients/${tomas.id}`, {
      token: owner.token,
      org: orgId,
      json: { trainerId: trainer.id },
    })
    const flags = async () => {
      await env.deps.notifier.idle()
      return env.db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, trainer.id), eq(notifications.kind, "risk_flag")))
    }
    await env.request("PUT", "/api/me/parq", { token: tomas.token, json: NO_PARQ })
    expect(await flags()).toHaveLength(0)
    const res = await env.request("PUT", "/api/me/parq", { token: tomas.token, json: { ...NO_PARQ, chestPain: true } })
    expect(res.data.status).toBe("needs_clearance")
    const sent = await flags()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ orgId, title: "Tomás actualizó su salud" })
    expect(sent[0]?.body).toMatch(/dolor en el pecho al moverse/)
    // Lo mismo otra vez: ningún aviso más.
    await env.request("PUT", "/api/me/parq", { token: tomas.token, json: { ...NO_PARQ, chestPain: true } })
    expect(await flags()).toHaveLength(1)
  })
})

describe("ficha guiada", () => {
  it("preguntas del servidor: 7 pasos al invitado, 6 al directo con el PAR-Q al final", async () => {
    const p = await env.signUp("preguntas@test.pe")
    const invited = await env.request("GET", "/api/me/profile/questions?context=invited", { token: p.token })
    expect(invited.data.map((s: { key: string }) => s.key)).toEqual([
      "objetivo",
      "nivel",
      "lesiones",
      "equipo",
      "dias",
      "comidas",
      "alergias",
    ])
    expect(invited.data[0]).toMatchObject({ index: 1, total: 7, title: "¿Qué quieres lograr?" })
    const direct = await env.request("GET", "/api/me/profile/questions?context=direct", { token: p.token })
    expect(direct.data).toHaveLength(6)
    expect(direct.data[5].key).toBe("salud")
    expect(direct.data[5].fields).toHaveLength(6)
  })

  it("responder paso a paso llena la ficha, crea lesiones y dice qué sigue", async () => {
    const owner = await env.signUp("ficha-dueno@test.pe", "Karla")
    const org = await env.createOrg(owner.token, "Gym Ficha")
    const lucia = await env.join(owner.token, org.id, "ficha-lucia@test.pe", "client")
    const put = (stepKey: string, answers: Record<string, unknown>) =>
      env.request("PUT", "/api/me/profile/answers", { token: lucia.token, json: { stepKey, answers } })

    const s1 = await put("objetivo", { goal: "bajar_grasa" })
    expect(s1.status).toBe(200)
    expect(s1.data.next).toBe("nivel")
    const s3 = await put("lesiones", { injuries: ["rodilla", "hombro"], injuriesNote: "Al bajar en la sentadilla" })
    expect(s3.data.profile.injuries).toHaveLength(2)
    expect(s3.data.profile.injuriesAnswered).toBe(true)
    // Repetir no duplica una lesión activa de la misma articulación.
    await put("lesiones", { injuries: ["rodilla"] })
    expect((await env.request("GET", "/api/me/profile", { token: lucia.token })).data.injuries).toHaveLength(2)

    const equip = await put("equipo", { places: ["gym"], equipmentItems: [] })
    expect(equip.data.profile.equipment.items).toContain("maquina")
    await put("dias", { daysPerWeek: "4", sessionMinutes: "60" })
    await put("comidas", { foodStyle: ["casa"], foodDislikes: "hígado, olluco", heightCm: "162", weightKg: 66.5 })
    const last = await put("alergias", { allergies: ["ninguna"] })
    expect(last.data.next).toBeNull()
    expect(last.data.profile).toMatchObject({
      daysPerWeek: 4,
      sessionMinutes: 60,
      foodDislikes: ["hígado", "olluco"],
      allergies: [],
      heightCm: 162,
      weightKg: 66.5,
    })
    const bad = await put("dias", { daysPerWeek: "9" })
    expect(bad.status).toBe(400)
    const unknown = await put("inventado", { goal: "energia" })
    expect(unknown.status).toBe(400)

    // Una molestia resuelta.
    const injuryId = last.data.profile.injuries.find((i: { joint: string }) => i.joint === "hombro").id
    const solved = await env.request("PATCH", `/api/me/injuries/${injuryId}`, {
      token: lucia.token,
      json: { status: "resuelta" },
    })
    expect(solved.data.injuries.find((i: { id: string }) => i.id === injuryId).status).toBe("resuelta")
  })
})

describe("la ficha desde el equipo", () => {
  it("el profesional con acceso la ve, la completa, ve el historial y le pide datos al cliente", async () => {
    const owner = await env.signUp("eq-dueno@test.pe", "Martín")
    const org = await env.createOrg(owner.token, "Gym Equipo")
    const karla = await env.join(owner.token, org.id, "eq-karla@test.pe", "trainer")
    const diego = await env.join(owner.token, org.id, "eq-diego@test.pe", "trainer")
    const sofia = await env.join(karla.token, org.id, "eq-sofia@test.pe", "client")

    const asClient = await env.request("GET", `/api/clients/${sofia.id}/profile`, { token: sofia.token, org: org.id })
    expect(asClient.status).toBe(403)
    const other = await env.request("GET", `/api/clients/${sofia.id}/profile`, { token: diego.token, org: org.id })
    expect(other.status).toBe(404)

    const patch = await env.request("PATCH", `/api/clients/${sofia.id}/profile`, {
      token: karla.token,
      org: org.id,
      json: { level: "principiante", activity: "de_pie", trainingLikes: ["máquinas"] },
    })
    expect(patch.status).toBe(200)
    expect(patch.data).toMatchObject({ level: "principiante", activity: "de_pie" })
    const strict = await env.request("PATCH", `/api/clients/${sofia.id}/profile`, {
      token: karla.token,
      org: org.id,
      json: { level: "experta" },
    })
    expect(strict.status).toBe(400)

    const inj = await env.request("POST", `/api/clients/${sofia.id}/injuries`, {
      token: karla.token,
      org: org.id,
      json: { joint: "rodilla", side: "derecha", description: "Molestia al bajar", since: "2026-11-28" },
    })
    expect(inj.status).toBe(201)
    expect(inj.data.injuries[0]).toMatchObject({ source: "profesional", confirmedBy: { id: karla.id } })

    const hist = await env.request("GET", `/api/clients/${sofia.id}/profile/history`, {
      token: karla.token,
      org: org.id,
    })
    expect(hist.data.map((h: { field: string }) => h.field)).toEqual(
      expect.arrayContaining(["level", "activity", "trainingLikes", "injuries"]),
    )
    expect(hist.data[0].by).toMatchObject({ id: karla.id })
    // La confirmada por Karla: Sofía corrige el texto, pero no la da por resuelta (se lo cuenta a ella).
    const confirmedId = inj.data.injuries[0].id
    const ownResolve = await env.request("PATCH", `/api/me/injuries/${confirmedId}`, {
      token: sofia.token,
      json: { status: "resuelta" },
    })
    expect(ownResolve.status).toBe(403)
    expect(ownResolve.data.error.details.reason).toBe("INJURY_CONFIRMED")
    const ownText = await env.request("PATCH", `/api/me/injuries/${confirmedId}`, {
      token: sofia.token,
      json: { description: "Me molesta al bajar escaleras" },
    })
    expect(ownText.status).toBe(200)
    expect(ownText.data.injuries[0]).toMatchObject({ status: "activa", description: "Me molesta al bajar escaleras" })

    const ask = await env.request("POST", `/api/clients/${sofia.id}/profile/ask`, {
      token: karla.token,
      org: org.id,
      json: { fields: ["injuries", "allergies"] },
    })
    expect(ask.status).toBe(202)
    const inbox = await env.request("GET", "/api/notifications", { token: sofia.token })
    expect(inbox.data.items[0]).toMatchObject({
      kind: "profile_requested",
      body: "Cuéntale lesiones o molestias y alergias para armar tu plan.",
      data: { fields: "injuries,allergies" },
    })

    // Señal de riesgo abierta → el profesional la cierra con nota.
    const [signal] = await env.db
      .insert(riskSignals)
      .values({ userId: sofia.id, kind: "dolor", joint: "rodilla", detail: "Dolor al bajar", sourceType: "checkin" })
      .returning()
    const closed = await env.request("POST", `/api/clients/${sofia.id}/risk-signals/${signal?.id}/close`, {
      token: karla.token,
      org: org.id,
      json: { note: "Ya lo revisé con ella" },
    })
    expect(closed.status).toBe(200)
    expect(closed.data.closedBy).toMatchObject({ id: karla.id })
  })

  it("PATCH /api/clients con datos del cuerpo escribe en la ficha y el detalle la lee", async () => {
    const owner = await env.signUp("cuerpo-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Cuerpo")
    const c = await env.join(owner.token, org.id, "cuerpo-cli@test.pe", "client")
    const res = await env.request("PATCH", `/api/clients/${c.id}`, {
      token: owner.token,
      org: org.id,
      json: { goal: "Bajar 4 kg para marzo", heightCm: 160, sex: "f" },
    })
    expect(res.data).toMatchObject({ goal: "Bajar 4 kg para marzo", heightCm: 160, sex: "f" })
    const [p] = await env.db.select().from(clientProfiles).where(eq(clientProfiles.userId, c.id))
    expect(p).toMatchObject({ goalDetail: "Bajar 4 kg para marzo", heightCm: 160, sex: "f" })
  })

  it("las notas del cliente son del equipo: el cliente no las lee en su propia ficha", async () => {
    const owner = await env.signUp("notas-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Notas")
    const karla = await env.join(owner.token, org.id, "notas-karla@test.pe", "trainer")
    const c = await env.join(karla.token, org.id, "notas-cli@test.pe", "client")
    const saved = await env.request("PATCH", `/api/clients/${c.id}`, {
      token: karla.token,
      org: org.id,
      json: { notes: "Le cuesta madrugar; mejor tarde." },
    })
    expect(saved.data.notes).toBe("Le cuesta madrugar; mejor tarde.")
    const staff = await env.request("GET", `/api/clients/${c.id}`, { token: owner.token, org: org.id })
    expect(staff.data.notes).toBe("Le cuesta madrugar; mejor tarde.")
    const own = await env.request("GET", `/api/clients/${c.id}`, { token: c.token, org: org.id })
    expect(own.status).toBe(200)
    expect(own.data.notes).toBeNull()
  })
})

describe("invitación por enlace", () => {
  it("sin correo: código corto, texto de WhatsApp, la acepta la primera cuenta y queda asignada", async () => {
    const owner = await env.signUp("link-dueno@test.pe", "Martín")
    const org = await env.createOrg(owner.token, "Gym Titan Link")
    const karla = await env.join(owner.token, org.id, "link-karla@test.pe", "trainer")

    const adminByLink = await env.request("POST", "/api/invitations", {
      token: owner.token,
      org: org.id,
      json: { channel: "link", role: "admin", name: "Ana" },
    })
    expect(adminByLink.status).toBe(400)
    const staffByTrainer = await env.request("POST", "/api/invitations", {
      token: karla.token,
      org: org.id,
      json: { channel: "link", role: "nutritionist", name: "Rosa" },
    })
    expect(staffByTrainer.status).toBe(403)

    const inv = await env.request("POST", "/api/invitations", {
      token: karla.token,
      org: org.id,
      json: { channel: "link", role: "client", name: "Daniel Ríos", phone: "+51 912 448 207" },
    })
    expect(inv.status).toBe(201)
    expect(inv.data.invitation).toMatchObject({ channel: "link", email: null, name: "Daniel Ríos", role: "client" })
    const code = inv.data.link.split("/i/")[1]
    expect(code).toMatch(/^[a-zA-Z2-9]{8}$/)
    expect(inv.data.whatsappText).toBe(
      `Hola Daniel, soy link-karla de Gym Titan Link. Te armé un espacio en Rutina Club para tus rutinas y tu dieta. Entra aquí y responde 7 preguntas cortas: http://web.test/i/${code}`,
    )

    const pub = await env.request("GET", `/api/public/invitations/by-code/${code}`)
    expect(pub.data).toMatchObject({ status: "pending", email: null, name: "Daniel Ríos", role: "client" })
    // El enlace no se acepta por la ruta de correo.
    const daniel = await env.signUp("cualquier-correo@test.pe", "Daniel")
    const byId = await env.request("POST", `/api/invitations/${inv.data.invitation.id}/accept`, { token: daniel.token })
    expect(byId.status).toBe(404)
    const ok = await env.request("POST", `/api/invitations/by-code/${code}/accept`, { token: daniel.token })
    expect(ok.status).toBe(200)
    expect(ok.data).toMatchObject({ role: "client", profileQuestions: true })
    const other = await env.signUp("segundo@test.pe")
    const twice = await env.request("POST", `/api/invitations/by-code/${code}/accept`, { token: other.token })
    expect(twice.status).toBe(409)

    const detail = await env.request("GET", `/api/clients/${daniel.id}`, { token: karla.token, org: org.id })
    expect(detail.data.trainer).toMatchObject({ id: karla.id })
    const assignments = await env.db
      .select()
      .from(clientAssignments)
      .where(and(eq(clientAssignments.orgId, org.id), eq(clientAssignments.clientId, daniel.id)))
    expect(assignments).toEqual([expect.objectContaining({ staffId: karla.id, discipline: "training", to: null })])

    // Cambiar de entrenador cierra la asignación anterior.
    const diego = await env.join(owner.token, org.id, "link-diego@test.pe", "trainer")
    await env.request("PATCH", `/api/clients/${daniel.id}`, {
      token: owner.token,
      org: org.id,
      json: { trainerId: diego.id },
    })
    const after = await env.db
      .select()
      .from(clientAssignments)
      .where(and(eq(clientAssignments.orgId, org.id), eq(clientAssignments.clientId, daniel.id)))
    expect(after.find((a) => a.staffId === karla.id)?.to).toBeTruthy()
    expect(after.find((a) => a.staffId === diego.id)?.to).toBeNull()
  })

  it("reenviar cambia el código; el equipo por enlace entra con su disciplina", async () => {
    const owner = await env.signUp("resend-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Resend")
    const inv = await env.request("POST", "/api/invitations", {
      token: owner.token,
      org: org.id,
      json: { channel: "link", role: "nutritionist", name: "Valeria Torres" },
    })
    const first = inv.data.link
    const again = await env.request("POST", `/api/invitations/${inv.data.invitation.id}/resend`, {
      token: owner.token,
      org: org.id,
    })
    expect(again.status).toBe(200)
    expect(again.data.link).not.toBe(first)
    expect(again.data.whatsappText).toContain("como nutricionista")
    const oldCode = first.split("/i/")[1]
    expect((await env.request("GET", `/api/public/invitations/by-code/${oldCode}`)).status).toBe(404)
    const valeria = await env.signUp("resend-valeria@test.pe")
    const code = again.data.link.split("/i/")[1]
    await env.request("POST", `/api/invitations/by-code/${code}/accept`, { token: valeria.token })
    const team = await env.request("GET", "/api/team", { token: owner.token, org: org.id })
    expect(team.data.find((m: { person: { id: string } }) => m.person.id === valeria.id)).toMatchObject({
      role: "nutritionist",
      disciplines: ["nutrition"],
    })
    // El dueño ajusta las disciplinas (también las suyas).
    const mine = await env.request("PATCH", `/api/team/${owner.id}`, {
      token: owner.token,
      org: org.id,
      json: { disciplines: ["training"] },
    })
    expect(mine.status).toBe(200)
  })
})

describe("eliminar la cuenta", () => {
  it("se borran la ficha, las lesiones, las señales, el PAR-Q y su espacio personal", async () => {
    const p = await env.signUp("borrar-directo@test.pe", "Borrar")
    const res = await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: {
        profile: { goal: "energia", injuries: [{ joint: "hombro", description: "Molesta" }] },
        parq: { ...NO_PARQ, joints: true },
      },
    })
    const orgId = res.data.org.id
    const del = await env.request("POST", "/api/auth/delete-user", {
      token: p.token,
      json: { password: "clave-segura-1" },
    })
    expect(del.status).toBe(200)
    expect(await env.db.select().from(clientProfiles).where(eq(clientProfiles.userId, p.id))).toHaveLength(0)
    expect(await env.db.select().from(clientInjuries).where(eq(clientInjuries.userId, p.id))).toHaveLength(0)
    expect(await env.db.select().from(riskSignals).where(eq(riskSignals.userId, p.id))).toHaveLength(0)
    expect(await env.db.select().from(parqResponses).where(eq(parqResponses.userId, p.id))).toHaveLength(0)
    expect(await env.db.select().from(orgs).where(eq(orgs.id, orgId))).toHaveLength(0)
  })
})

describe("bordes", () => {
  it("usuario directo: si la ficha no es válida no queda un espacio a medias y el reintento funciona", async () => {
    const p = await env.signUp("directo-reintento@test.pe")
    const bad = await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: { profile: { birthDate: "2020-01-01" }, parq: NO_PARQ },
    })
    expect(bad.status).toBe(400)
    const ok = await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: { profile: { birthDate: "1990-01-01" }, parq: NO_PARQ },
    })
    expect(ok.status).toBe(201)
  })

  it("no se toca la lesión ni la señal de otra persona", async () => {
    const owner = await env.signUp("scope-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Scope")
    const a = await env.join(owner.token, org.id, "scope-a@test.pe", "client")
    const b = await env.join(owner.token, org.id, "scope-b@test.pe", "client")
    const injB = await env.request("POST", `/api/clients/${b.id}/injuries`, {
      token: owner.token,
      org: org.id,
      json: { joint: "hombro", description: "Molesta" },
    })
    const injuryB = injB.data.injuries[0].id
    // A no puede cambiar la lesión de B por su ruta.
    const mine = await env.request("PATCH", `/api/me/injuries/${injuryB}`, {
      token: a.token,
      json: { status: "resuelta" },
    })
    expect(mine.status).toBe(404)
    // Ni el equipo por la ruta de otro cliente.
    const crossed = await env.request("PATCH", `/api/clients/${a.id}/injuries/${injuryB}`, {
      token: owner.token,
      org: org.id,
      json: { status: "resuelta" },
    })
    expect(crossed.status).toBe(404)
    const [signal] = await env.db
      .insert(riskSignals)
      .values({ userId: b.id, kind: "dolor", detail: "Dolor", sourceType: "checkin" })
      .returning()
    const close = await env.request("POST", `/api/clients/${a.id}/risk-signals/${signal?.id}/close`, {
      token: owner.token,
      org: org.id,
      json: { note: "x" },
    })
    expect(close.status).toBe(404)
  })

  it("el dueño de un espacio de entrenador (POST /orgs viejo) queda a cargo del cliente que invita", async () => {
    const coach = await env.signUp("viejo-coach@test.pe")
    const org = await env.createOrg(coach.token, "Coach Viejo", "trainer")
    const c = await env.join(coach.token, org.id, "viejo-cli@test.pe", "client")
    const detail = await env.request("GET", `/api/clients/${c.id}`, { token: coach.token, org: org.id })
    expect(detail.data.trainer).toMatchObject({ id: coach.id })
    expect(detail.data.nutritionist).toMatchObject({ id: coach.id })
  })

  it("si el entrenador pasa a nutricionista o elimina su cuenta, sus asignaciones se cierran", async () => {
    const owner = await env.signUp("cierre-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Cierre")
    const t1 = await env.join(owner.token, org.id, "cierre-t1@test.pe", "trainer")
    const t2 = await env.join(owner.token, org.id, "cierre-t2@test.pe", "trainer")
    const c1 = await env.join(t1.token, org.id, "cierre-c1@test.pe", "client")
    const c2 = await env.join(t2.token, org.id, "cierre-c2@test.pe", "client")
    const open = async (staffId: string) =>
      (await env.db.select().from(clientAssignments).where(eq(clientAssignments.staffId, staffId))).filter(
        (a) => a.to === null,
      )
    expect(await open(t1.id)).toHaveLength(1)
    await env.request("PATCH", `/api/team/${t1.id}`, {
      token: owner.token,
      org: org.id,
      json: { role: "nutritionist" },
    })
    expect(await open(t1.id)).toHaveLength(0)
    expect(await open(t2.id)).toHaveLength(1)
    const del = await env.request("POST", "/api/auth/delete-user", {
      token: t2.token,
      json: { password: "clave-segura-1" },
    })
    expect(del.status).toBe(200)
    // El historial queda (a nombre de la cuenta anónima), pero cerrado.
    const rows = await env.db.select().from(clientAssignments).where(eq(clientAssignments.clientId, c2.id))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.to).toBeTruthy()
    expect(rows[0]?.staffId).not.toBe(t2.id)
    expect(c1.id).toBeTruthy()
  })
})
