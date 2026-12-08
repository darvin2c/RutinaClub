import { workouts } from "@easygym/db"
import { beforeAll, describe, expect, it } from "vitest"
import { DEFAULT_PREFS } from "../src/services/notify"
import { localClock, runReminders } from "../src/services/reminders"
import { createTestEnv, type TestEnv } from "./helpers"

// Base propia: los recordatorios recorren a todos los clientes.
let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

async function setup(prefix: string) {
  const owner = await env.signUp(`${prefix}-dueno@test.pe`, "Dueño")
  const org = await env.createOrg(owner.token, `Gym ${prefix}`)
  const trainer = await env.join(owner.token, org.id, `${prefix}-t@test.pe`, "trainer")
  const nutri = await env.join(owner.token, org.id, `${prefix}-n@test.pe`, "nutritionist")
  const client = await env.join(trainer.token, org.id, `${prefix}-c@test.pe`, "client")
  return { owner, org, trainer, nutri, client }
}

const inbox = async (token: string, query = "") =>
  (await env.request("GET", `/api/notifications${query}`, { token })).data

describe("recordatorios", () => {
  // 2027-01-05 es martes; Lima es UTC-5.
  const lima = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00-05:00`)

  it("entrenar, comidas, check-in semanal y membresía, una sola vez y en la hora local", async () => {
    const { owner, org, trainer, client } = await setup("rc")
    const T = { token: trainer.token, org: org.id }
    const N = { token: owner.token, org: org.id }
    expect(localClock(lima("2027-01-05", "18:05"), "America/Lima")).toEqual({ minutes: 18 * 60 + 5, weekday: 2 })

    const ex = (await env.request("GET", "/api/exercises", T)).data[0]
    const r = await env.request("POST", "/api/routines", {
      ...T,
      json: {
        name: "Fuerza",
        isTemplate: true,
        days: ["A", "B"].map((name) => ({
          name,
          exercises: [{ exerciseId: ex.id, sets: 3, repsMin: 8, repsMax: 10, restSeconds: 90 }],
        })),
      },
    })
    const routine = await env.request("POST", `/api/routines/${r.data.id}/assign`, {
      ...T,
      json: { clientId: client.id, startDate: "2026-12-01" },
    })
    const d = await env.request("POST", "/api/diets", {
      ...N,
      json: {
        name: "Plan",
        isTemplate: true,
        kcalTarget: 1800,
        proteinG: 120,
        carbsG: 200,
        fatG: 55,
        meals: [{ name: "Cena", time: "19:30", exchanges: { cereales: 1 }, exampleMenu: "Sopa" }],
      },
    })
    expect(d.status).toBe(201)
    const dietAssigned = await env.request("POST", `/api/diets/${d.data.id}/assign`, {
      ...N,
      json: { clientId: client.id, startDate: "2026-12-01" },
    })
    expect(dietAssigned.status).toBe(201)
    await env.request("PATCH", `/api/clients/${client.id}`, {
      token: owner.token,
      org: org.id,
      json: { membershipEndsAt: "2027-01-09" },
    })
    await env.deps.notifier.idle()
    await env.request("POST", "/api/notifications/read", { token: client.token, json: {} })
    const kinds = async (token: string) =>
      (await inbox(token, "?unread=true")).items.map((n: { kind: string; body: string }) => `${n.kind}: ${n.body}`)

    // 16:00: aún no toca entrenar; la membresía sí (al cliente y a su equipo: entrenador y dueño).
    let res = await runReminders(env.deps, lima("2027-01-05", "16:00"))
    expect(res).toEqual({ workout: 0, meal: 0, checkin: 0, membership: 3 })
    expect(await kinds(client.token)).toEqual([
      "membership_expiring: Vence el 9 de enero. Coordina tu renovación con Gym rc.",
    ])
    expect((await kinds(owner.token))[0]).toBe("membership_expiring: La membresía de rc-c vence el 9 de enero.")

    // 18:05: entrenar. Repetir no duplica.
    res = await runReminders(env.deps, lima("2027-01-05", "18:05"))
    expect(res).toEqual({ workout: 1, meal: 0, checkin: 0, membership: 0 })
    expect((await runReminders(env.deps, lima("2027-01-05", "18:40"))).workout).toBe(0)
    expect((await kinds(client.token))[0]).toBe(
      "workout_reminder: Tu rutina Fuerza te espera. Registra tu sesión en la app.",
    )

    // Al día siguiente ya entrenó: no avisa. Tampoco si ya completó las sesiones de la semana.
    const day = routine.data.days[0]
    await env.db.insert(workouts).values({
      orgId: org.id,
      clientId: client.id,
      routineDayId: day.id,
      dayName: day.name,
      startedAt: lima("2027-01-06", "07:00"),
    })
    expect((await runReminders(env.deps, lima("2027-01-06", "18:10"))).workout).toBe(0)
    await env.db.insert(workouts).values({
      orgId: org.id,
      clientId: client.id,
      routineDayId: day.id,
      dayName: day.name,
      startedAt: lima("2027-01-04", "07:00"),
    })
    expect((await runReminders(env.deps, lima("2027-01-07", "18:10"))).workout).toBe(0)

    // Comidas a las 20:35 si no registró nada.
    expect((await runReminders(env.deps, lima("2027-01-05", "20:35"))).meal).toBe(1)
    // Lunes 09:10: check-in semanal.
    expect((await runReminders(env.deps, lima("2027-01-11", "09:10"))).checkin).toBe(1)
    expect((await runReminders(env.deps, lima("2027-01-12", "09:10"))).checkin).toBe(0)

    // Con el recordatorio apagado no llega.
    await env.request("PUT", "/api/me/notification-prefs", {
      token: client.token,
      json: { ...DEFAULT_PREFS, mealReminder: { enabled: false, time: "20:30" } },
    })
    expect((await runReminders(env.deps, lima("2027-01-08", "20:35"))).meal).toBe(0)
    // Cliente inactivo: nada.
    await env.request("PATCH", `/api/clients/${client.id}`, {
      token: owner.token,
      org: org.id,
      json: { status: "inactive" },
    })
    expect(await runReminders(env.deps, lima("2027-01-13", "18:10"))).toEqual({
      workout: 0,
      meal: 0,
      checkin: 0,
      membership: 0,
    })
  })
})
