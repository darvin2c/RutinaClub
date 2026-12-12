import { routineExercises, workouts } from "@easygym/db"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

describe("rutina → asignar → entrenar → récord", () => {
  it("flujo completo", async () => {
    const owner = await env.signUp("tr-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Tr")
    const trainer = await env.join(owner.token, org.id, "tr-t@test.pe", "trainer")
    const nutri = await env.join(owner.token, org.id, "tr-n@test.pe", "nutritionist")
    const client = await env.join(trainer.token, org.id, "tr-c@test.pe", "client")
    const T = { token: trainer.token, org: org.id }
    const C = { token: client.token, org: org.id }

    const chest = await env.request("GET", "/api/exercises?muscle=pecho", T)
    expect(chest.data.length).toBeGreaterThan(0)
    expect(chest.data.every((e: { primaryMuscle: string }) => e.primaryMuscle === "pecho")).toBe(true)
    const legs = await env.request("GET", "/api/exercises?muscle=cuadriceps&equipment=barra", T)
    const bench = chest.data[0]
    const squat = legs.data[0]

    const input = {
      name: "Fuerza básica",
      description: "Dos días",
      isTemplate: true,
      days: [
        {
          name: "Día A",
          exercises: [{ exerciseId: bench.id, sets: 2, repsMin: 6, repsMax: 8, restSeconds: 120, targetWeightKg: 40 }],
        },
        { name: "Día B", exercises: [{ exerciseId: squat.id, sets: 2, repsMin: 5, repsMax: 5, restSeconds: 150 }] },
      ],
    }
    // Nutricionista solo ve rutinas.
    expect((await env.request("POST", "/api/routines", { token: nutri.token, org: org.id, json: input })).status).toBe(
      403,
    )
    const bad = await env.request("POST", "/api/routines", {
      ...T,
      json: { ...input, days: [{ name: "X", exercises: [{ ...input.days[0]?.exercises[0], exerciseId: "nope" }] }] },
    })
    expect(bad.status).toBe(400)
    const tpl = await env.request("POST", "/api/routines", { ...T, json: input })
    expect(tpl.status).toBe(201)
    // Se retira (§13): crear y editar planes pasa a los hilos de la IA; leer se queda.
    expect(tpl.headers.get("deprecation")).toBe("true")
    expect(tpl.data).toMatchObject({
      name: "Fuerza básica",
      isTemplate: true,
      clientId: null,
      createdBy: { id: trainer.id },
    })
    expect(tpl.data.days[0].exercises[0]).toMatchObject({ sets: 2, targetWeightKg: 40, exercise: { id: bench.id } })
    expect(
      (await env.request("GET", "/api/routines?templates=true", { token: nutri.token, org: org.id })).data,
    ).toHaveLength(1)

    // El cliente no ve plantillas
    expect((await env.request("GET", `/api/routines/${tpl.data.id}`, C)).status).toBe(404)

    const assigned = await env.request("POST", `/api/routines/${tpl.data.id}/assign`, {
      ...T,
      json: { clientId: client.id, startDate: "2026-12-01" },
    })
    expect(assigned.status).toBe(201)
    expect(assigned.headers.get("deprecation")).toBe("true")
    expect(assigned.data).toMatchObject({ isTemplate: false, clientId: client.id, startDate: "2026-12-01" })
    expect(assigned.data.id).not.toBe(tpl.data.id)

    // Editar la copia no cambia la plantilla.
    await env.request("PUT", `/api/routines/${assigned.data.id}`, {
      ...T,
      json: { ...input, name: "Fuerza de Ana", isTemplate: false },
    })
    expect((await env.request("GET", `/api/routines/${tpl.data.id}`, T)).data.name).toBe("Fuerza básica")

    const plan = await env.request("GET", "/api/me/plan", C)
    expect(plan.status).toBe(200)
    expect(plan.data.routine.name).toBe("Fuerza de Ana")
    expect(plan.data.week).toHaveLength(7)
    expect(plan.data.streakDays).toBe(0)
    const dayA = plan.data.routine.days[0]
    expect(plan.data.nextDayId).toBe(dayA.id)
    const mine = await env.request("GET", "/api/routines", C)
    expect(mine.data[0].id).toBe(assigned.data.id)
    expect(mine.headers.get("deprecation")).toBeNull()
    expect((await env.request("GET", "/api/me/plan", T)).status).toBe(403)

    // Entrenar
    expect((await env.request("POST", "/api/workouts", { ...T, json: { routineDayId: dayA.id } })).status).toBe(403)
    const w1 = await env.request("POST", "/api/workouts", { ...C, json: { routineDayId: dayA.id } })
    expect(w1.status).toBe(201)
    expect(w1.data.sets).toHaveLength(2)
    expect(w1.data.sets[0]).toMatchObject({ setNumber: 1, done: false, previous: null, weightKg: 40 })
    // Retomar la sesión abierta
    expect((await env.request("POST", "/api/workouts", { ...C, json: { routineDayId: dayA.id } })).data.id).toBe(
      w1.data.id,
    )
    const reId = w1.data.sets[0].routineExerciseId
    const put = await env.request("PUT", `/api/workouts/${w1.data.id}/sets`, {
      ...C,
      json: {
        sets: [
          { routineExerciseId: reId, setNumber: 1, weightKg: 40, reps: 8, done: true },
          { routineExerciseId: reId, setNumber: 2, weightKg: 42.5, reps: 6, done: true },
        ],
      },
    })
    expect(put.status).toBe(200)
    expect(put.data.sets.map((s: { weightKg: number }) => s.weightKg)).toEqual([40, 42.5])
    const fin = await env.request("POST", `/api/workouts/${w1.data.id}/finish`, C)
    expect(fin.data.finishedAt).toMatch(/-05:00$/)
    // Ya terminado: el cliente corrige una serie (el equipo no) y, con replace, quita la de más.
    expect(
      (
        await env.request("PUT", `/api/workouts/${w1.data.id}/sets`, {
          ...T,
          json: { sets: [{ routineExerciseId: reId, setNumber: 2, weightKg: 45, reps: 6, done: true }] },
        })
      ).status,
    ).toBe(403)
    const fixed = await env.request("PUT", `/api/workouts/${w1.data.id}/sets`, {
      ...C,
      json: { sets: [{ routineExerciseId: reId, setNumber: 2, weightKg: 45, reps: 5, done: true }] },
    })
    expect(fixed.status).toBe(200)
    expect(fixed.data.finishedAt).toBe(fin.data.finishedAt)
    expect(fixed.data.sets[0].exerciseName).toBe(bench.name)
    expect(fixed.data.sets.map((s: { weightKg: number; reps: number }) => [s.weightKg, s.reps])).toEqual([
      [40, 8],
      [45, 5],
    ])
    const trimmed = await env.request("PUT", `/api/workouts/${w1.data.id}/sets`, {
      ...C,
      json: { replace: true, sets: [{ routineExerciseId: reId, setNumber: 2, weightKg: 42.5, reps: 6, done: true }] },
    })
    expect(trimmed.data.sets.map((s: { setNumber: number }) => s.setNumber)).toEqual([2])
    // La rutina cambia después (el ejercicio sale del día): lo ya entrenado se sigue corrigiendo, sin perder series.
    const [reRow] = await env.db.select().from(routineExercises).where(eq(routineExercises.id, reId))
    await env.db.delete(routineExercises).where(eq(routineExercises.id, reId))
    const afterChange = await env.request("PUT", `/api/workouts/${w1.data.id}/sets`, {
      ...C,
      json: { replace: true, sets: [{ routineExerciseId: reId, setNumber: 2, weightKg: 42.5, reps: 7, done: true }] },
    })
    expect(afterChange.status).toBe(200)
    expect(afterChange.data.sets).toHaveLength(1)
    expect(afterChange.data.sets[0].exerciseName).toBe(bench.name)
    if (reRow) await env.db.insert(routineExercises).values(reRow)
    await env.request("PUT", `/api/workouts/${w1.data.id}/sets`, {
      ...C,
      json: {
        replace: true,
        sets: [
          { routineExerciseId: reId, setNumber: 1, weightKg: 40, reps: 8, done: true },
          { routineExerciseId: reId, setNumber: 2, weightKg: 42.5, reps: 6, done: true },
        ],
      },
    })

    // Sesión anterior aparece como "previous"; ajustamos la fecha para que la nueva sea posterior.
    await env.db
      .update(workouts)
      .set({
        startedAt: new Date(Date.now() - 2 * 86400000),
        finishedAt: new Date(Date.now() - 2 * 86400000 + 3600000),
      })
      .where(eq(workouts.id, w1.data.id))
    const plan2 = await env.request("GET", "/api/me/plan", C)
    expect(plan2.data.nextDayId).toBe(plan2.data.routine.days[1].id)
    const w2 = await env.request("POST", "/api/workouts", { ...C, json: { routineDayId: dayA.id } })
    expect(w2.data.sets[1].previous).toEqual({ weightKg: 42.5, reps: 6 })
    await env.request("PUT", `/api/workouts/${w2.data.id}/sets`, {
      ...C,
      json: {
        sets: [
          { routineExerciseId: reId, setNumber: 1, weightKg: 45, reps: 0, done: true },
          { routineExerciseId: reId, setNumber: 3, weightKg: 30, reps: 10, done: true },
        ],
      },
    })
    await env.request("POST", `/api/workouts/${w2.data.id}/finish`, C)

    // Récord: mayor peso con al menos 1 repetición (45 kg con 0 reps no cuenta).
    const hist = await env.request("GET", `/api/exercises/${bench.id}/history`, C)
    expect(hist.status).toBe(200)
    expect(hist.data.record).toMatchObject({ weightKg: 42.5, reps: 6 })
    expect(hist.data.sessions).toHaveLength(2)
    const histStaff = await env.request("GET", `/api/exercises/${bench.id}/history?clientId=${client.id}`, T)
    expect(histStaff.data.record.weightKg).toBe(42.5)
    const progress = await env.request("GET", "/api/progress", C)
    expect(progress.data.records).toEqual([
      expect.objectContaining({ exercise: { id: bench.id, name: bench.name }, weightKg: 42.5, reps: 6 }),
    ])

    // Listado y detalle desde el equipo; otro cliente no ve.
    const list = await env.request("GET", `/api/workouts?clientId=${client.id}`, T)
    expect(list.data).toHaveLength(2)
    expect((await env.request("GET", `/api/workouts/${w2.data.id}`, T)).status).toBe(200)
    const other = await env.join(owner.token, org.id, "tr-otro@test.pe", "client")
    expect((await env.request("GET", `/api/workouts/${w2.data.id}`, { token: other.token, org: org.id })).status).toBe(
      404,
    )
    expect(
      (await env.request("GET", `/api/workouts?clientId=${client.id}`, { token: other.token, org: org.id })).status,
    ).toBe(403)

    // Cumplimiento y racha
    const row = await env.request("GET", `/api/clients/${client.id}`, T)
    expect(row.data.compliance.workout).toBe(100)
    expect(row.data.routine.name).toBe("Fuerza de Ana")
    expect(row.data.lastWorkoutAt).toBeTruthy()
    const plan3 = await env.request("GET", "/api/me/plan", C)
    expect(plan3.data.streakDays).toBe(1)

    // Borrar un entrenamiento: sus series y su récord se van; la lista y el progreso se recalculan.
    expect((await env.request("DELETE", `/api/workouts/${w1.data.id}`, T)).status).toBe(403)
    expect((await env.request("DELETE", `/api/workouts/${w1.data.id}`, C)).status).toBe(204)
    expect((await env.request("DELETE", `/api/workouts/${w1.data.id}`, C)).status).toBe(404)
    expect((await env.request("GET", `/api/workouts?clientId=${client.id}`, T)).data).toHaveLength(1)
    const afterDelete = await env.request("GET", "/api/progress", C)
    expect(afterDelete.data.records).toEqual([expect.objectContaining({ weightKg: 30, reps: 10 })])

    // Reasignar reemplaza la activa
    const again = await env.request("POST", `/api/routines/${tpl.data.id}/assign`, {
      ...T,
      json: { clientId: client.id, startDate: "2026-12-08" },
    })
    expect(
      (await env.request("GET", `/api/routines?clientId=${client.id}`, T)).data.map((r: { id: string }) => r.id),
    ).toEqual([again.data.id])

    // Ejercicios propios: crear, editar, borrar; los globales no se tocan.
    const own = await env.request("POST", "/api/exercises", {
      ...T,
      json: {
        name: "Press en máquina casera",
        primaryMuscle: "pecho",
        equipment: "maquina",
        level: "principiante",
        instructions: ["Empuja."],
      },
    })
    expect(own.data).toMatchObject({ orgId: org.id, license: "propio" })
    expect(
      (await env.request("PATCH", `/api/exercises/${own.data.id}`, { ...T, json: { name: "Press casero" } })).data.name,
    ).toBe("Press casero")
    expect((await env.request("PATCH", `/api/exercises/${bench.id}`, { ...T, json: { name: "X" } })).status).toBe(403)
    expect((await env.request("DELETE", `/api/exercises/${own.data.id}`, T)).status).toBe(204)
    expect((await env.request("GET", "/api/exercises?q=casero", T)).data).toEqual([])
  })
})
