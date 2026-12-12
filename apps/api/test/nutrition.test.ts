import { todayInZone } from "@easygym/db"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, imageForm, type TestEnv, testImage } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

const dietInput = {
  name: "Déficit 1800",
  isTemplate: true,
  kcalTarget: 1800,
  proteinG: 120,
  carbsG: 200,
  fatG: 55,
  notes: "Agua 2 L",
  meals: [
    { name: "Desayuno", time: "07:30", exchanges: { cereales: 2, lacteos: 1 }, exampleMenu: "Avena con leche" },
    { name: "Almuerzo", time: "13:00", exchanges: { cereales: 3, carnes: 2 } },
  ],
}

async function setup(prefix: string) {
  const owner = await env.signUp(`${prefix}-dueno@test.pe`)
  const org = await env.createOrg(owner.token, `Gym ${prefix}`)
  const nutri = await env.join(owner.token, org.id, `${prefix}-n@test.pe`, "nutritionist")
  const trainer = await env.join(owner.token, org.id, `${prefix}-t@test.pe`, "trainer")
  const client = await env.join(nutri.token, org.id, `${prefix}-c@test.pe`, "client")
  return { owner, org, nutri, trainer, client }
}

describe("dieta → registrar comida → totales", () => {
  it("flujo completo con cálculo desde la tabla", async () => {
    const { org, nutri, trainer, client } = await setup("nu")
    const N = { token: nutri.token, org: org.id }
    const C = { token: client.token, org: org.id }

    const groups = await env.request("GET", "/api/exchange-groups", C)
    expect(groups.data.map((g: { key: string }) => g.key)).toContain("cereales")
    expect(Object.keys(groups.data[0]).sort()).toEqual(["key", "name"])

    // Entrenador no crea dietas si hay nutricionista en la organización.
    expect(
      (await env.request("POST", "/api/diets", { token: trainer.token, org: org.id, json: dietInput })).status,
    ).toBe(403)
    const tpl = await env.request("POST", "/api/diets", { ...N, json: dietInput })
    expect(tpl.headers.get("deprecation")).toBe("true")
    expect(tpl.status).toBe(201)
    expect(tpl.data).toMatchObject({ name: "Déficit 1800", kcalTarget: 1800, notes: "Agua 2 L", clientId: null })
    expect(tpl.data.meals[0]).toMatchObject({
      name: "Desayuno",
      order: 0,
      exchanges: { cereales: 2, lacteos: 1 },
      exampleMenu: "Avena con leche",
    })
    const assigned = await env.request("POST", `/api/diets/${tpl.data.id}/assign`, {
      ...N,
      json: { clientId: client.id, startDate: "2026-12-01" },
    })
    expect(assigned.status).toBe(201)
    expect(assigned.data).toMatchObject({ clientId: client.id, isTemplate: false, startDate: "2026-12-01" })
    expect((await env.request("GET", "/api/diets", C)).data[0].id).toBe(assigned.data.id)
    expect((await env.request("GET", "/api/me/plan", C)).data.diet.kcalTarget).toBe(1800)

    // Buscar alimentos
    const rice = (await env.request("GET", "/api/foods?q=arroz blanco", C)).data[0]
    // Sin tildes ni mayúsculas: «platano» encuentra «Plátano»; «PLÁTANO» también.
    const names = async (q: string) =>
      ((await env.request("GET", `/api/foods?q=${encodeURIComponent(q)}`, C)).data as { name: string }[]).map(
        (f) => f.name,
      )
    const plain = await names("platano")
    expect(plain.length).toBeGreaterThan(0)
    expect(plain.every((n) => /pl[aá]tano/i.test(n))).toBe(true)
    expect(plain.some((n) => n.includes("Plátano"))).toBe(true)
    expect(await names("PLÁTANO")).toEqual(plain)
    expect(rice.name).toMatch(/Arroz blanco/)
    const dishes = await env.request("GET", "/api/foods?dishes=true&limit=5", C)
    expect(dishes.data.every((f: { isDish: boolean }) => f.isDish)).toBe(true)
    expect(dishes.data.length).toBeLessThanOrEqual(5)

    // Alimento propio (nutricionista) y validación de rangos
    const own = await env.request("POST", "/api/foods", {
      ...N,
      json: {
        name: "Batido de la casa",
        group: "lacteos",
        per100g: { kcal: 80, proteinG: 8, carbsG: 9, fatG: 1.2 },
        portions: [{ label: "1 vaso", grams: 300 }],
      },
    })
    expect(own.status).toBe(201)
    expect(own.data).toMatchObject({ orgId: org.id, per100g: { fiberG: null } })
    expect((await env.request("POST", "/api/foods", { ...C, json: own.data })).status).toBe(403)

    const date = todayInZone("America/Lima")
    const log1 = await env.request("POST", "/api/food-logs", {
      ...C,
      json: { date, mealName: "Almuerzo", foodId: rice.id, grams: 160 },
    })
    expect(log1.status).toBe(201)
    const k = rice.per100g
    expect(log1.data).toMatchObject({
      mealName: "Almuerzo",
      grams: 160,
      source: "manual",
      photoUrl: null,
      food: { id: rice.id, name: rice.name },
      macros: { kcal: Math.round(k.kcal * 1.6), proteinG: Math.round(k.proteinG * 16) / 10 },
    })
    const log2 = await env.request("POST", "/api/food-logs", {
      ...C,
      json: { date, mealName: "Cena", foodId: own.data.id, grams: 300 },
    })
    expect(log2.data.macros).toEqual({ kcal: 240, proteinG: 24, carbsG: 27, fatG: 3.6 })
    expect(
      (
        await env.request("POST", "/api/food-logs", {
          ...N,
          json: { date, mealName: "Cena", foodId: rice.id, grams: 10 },
        })
      ).status,
    ).toBe(403)

    const day = await env.request("GET", `/api/food-logs?clientId=${client.id}&date=${date}`, N)
    expect(day.status).toBe(200)
    expect(day.data.entries).toHaveLength(2)
    expect(day.data.totals.kcal).toBe(log1.data.macros.kcal + 240)
    expect(day.data.targets).toEqual({ kcal: 1800, proteinG: 120, carbsG: 200, fatG: 55 })
    const mine = await env.request("GET", "/api/food-logs", C)
    expect(mine.data.date).toBe(date)

    // Corregir lo registrado: los gramos (macros otra vez desde la tabla) y la comida.
    const fixed = await env.request("PATCH", `/api/food-logs/${log2.data.id}`, { ...C, json: { grams: 150 } })
    expect(fixed.status).toBe(200)
    expect(fixed.data).toMatchObject({ id: log2.data.id, grams: 150, mealName: "Cena" })
    expect(fixed.data.macros).toEqual({ kcal: 120, proteinG: 12, carbsG: 13.5, fatG: 1.8 })
    const moved = await env.request("PATCH", `/api/food-logs/${log2.data.id}`, { ...C, json: { mealName: "Almuerzo" } })
    expect(moved.data).toMatchObject({ grams: 150, mealName: "Almuerzo" })
    const after = await env.request("GET", `/api/food-logs?clientId=${client.id}&date=${date}`, N)
    expect(after.data.totals.kcal).toBe(log1.data.macros.kcal + 120)
    expect((await env.request("PATCH", `/api/food-logs/${log2.data.id}`, { ...C, json: {} })).status).toBe(400)
    expect((await env.request("PATCH", `/api/food-logs/${log2.data.id}`, { ...C, json: { grams: 0 } })).status).toBe(
      400,
    )
    expect((await env.request("PATCH", `/api/food-logs/${log2.data.id}`, { ...N, json: { grams: 10 } })).status).toBe(
      403,
    )
    // El alimento, para la hoja de corregir: los generales y los del espacio.
    const one = await env.request("GET", `/api/foods/${own.data.id}`, C)
    expect(one.status).toBe(200)
    expect(one.data).toMatchObject({ id: own.data.id, per100g: { kcal: 80 } })
    expect((await env.request("GET", "/api/foods/no-existe", C)).status).toBe(404)

    expect((await env.request("DELETE", `/api/food-logs/${log2.data.id}`, C)).status).toBe(204)
    expect((await env.request("GET", "/api/food-logs", C)).data.entries).toHaveLength(1)

    // Editar dieta del cliente: el entrenador no (tiene nutricionista asignado); el nutricionista sí.
    expect(
      (
        await env.request("PUT", `/api/diets/${assigned.data.id}`, {
          token: trainer.token,
          org: org.id,
          json: dietInput,
        })
      ).status,
    ).toBe(404)
    const edit = await env.request("PUT", `/api/diets/${assigned.data.id}`, {
      ...N,
      json: { ...dietInput, kcalTarget: 1700, meals: [dietInput.meals[0]] },
    })
    expect(edit.data.kcalTarget).toBe(1700)
    expect(edit.data.meals).toHaveLength(1)
    expect(edit.data.meals[0].id).toBe(assigned.data.meals[0].id)
    expect((await env.request("GET", `/api/diets/${tpl.data.id}`, N)).data.kcalTarget).toBe(1800)
  })
})

describe("foto del plato (proveedor simulado)", () => {
  it("analiza, confirma, redacta mensaje y respeta el tope diario (429)", async () => {
    const { owner, org, client } = await setup("ph")
    const C = { token: client.token, org: org.id }
    await env.request("PATCH", "/api/orgs/current", { token: owner.token, org: org.id, json: { dailyPhotoLimit: 2 } })

    const img = await testImage(7, 2400, 1800)
    const a1 = await env.request("POST", "/api/food-photos", {
      ...C,
      form: imageForm("image", img, { mealName: "Almuerzo" }),
    })
    expect(a1.status).toBe(201)
    expect(a1.data).toMatchObject({ provider: "simulado", hasFood: true, remainingToday: 1 })
    expect(a1.data.candidates.length).toBe(3)
    expect(a1.data.candidates[0].confidence).toBeGreaterThan(a1.data.candidates[1].confidence)
    expect(a1.data.components[0].box).toMatchObject({ top: expect.any(Number), left: expect.any(Number) })
    expect(a1.data.portion.options.map((o: { factor: number }) => o.factor)).toEqual([0.5, 1, 1.5, 2])
    expect(a1.data.portion.options[1].label).toMatch(/^1 /)

    // La imagen se guardó normalizada (JPEG, lado mayor ≤ 1568).
    const file = await env.app.request(new URL(a1.data.imageUrl).pathname, {
      headers: { authorization: `Bearer ${client.token}` },
    })
    expect(file.headers.get("content-type")).toBe("image/jpeg")
    const sharp = (await import("sharp")).default
    const meta = await sharp(new Uint8Array(await file.arrayBuffer())).metadata()
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(1568)

    // Determinista: la misma foto da el mismo plato.
    const a2 = await env.request("POST", "/api/food-photos", {
      ...C,
      form: imageForm("image", img, { mealName: "Cena" }),
    })
    expect(a2.data.candidates[0].foodId).toBe(a1.data.candidates[0].foodId)
    expect(a2.data.remainingToday).toBe(0)

    const over = await env.request("POST", "/api/food-photos", { ...C, form: imageForm("image", img) })
    expect(over.status).toBe(429)
    expect(over.data.error.code).toBe("limit_reached")
    expect(over.data.error.message).toMatch(/2 fotos/)

    // Confirmar con corrección de porción
    const chosen = a1.data.candidates[0]
    const opt = a1.data.portion.options[2]
    const conf = await env.request("POST", `/api/food-photos/${a1.data.id}/confirm`, {
      ...C,
      json: { foodId: chosen.foodId, portionFactor: 1.5, mealName: "Almuerzo" },
    })
    expect(conf.status).toBe(200)
    expect(conf.data.foodLog).toMatchObject({
      source: "photo",
      grams: opt.grams,
      food: { id: chosen.foodId },
      mealName: "Almuerzo",
    })
    expect(conf.data.foodLog.photoUrl).toBe(a1.data.imageUrl)
    expect(conf.data.totals.kcal).toBe(conf.data.foodLog.macros.kcal)
    expect(conf.data.message).toContain("Listo")
    expect(conf.data.message).toContain(String(conf.data.foodLog.macros.kcal))
    expect(
      (
        await env.request("POST", `/api/food-photos/${a1.data.id}/confirm`, {
          ...C,
          json: { foodId: chosen.foodId, portionFactor: 1, mealName: "Almuerzo" },
        })
      ).status,
    ).toBe(409)

    // Otro cliente no puede confirmar la foto ajena.
    const other = await env.join(owner.token, org.id, "ph-otro@test.pe", "client")
    expect(
      (
        await env.request("POST", `/api/food-photos/${a2.data.id}/confirm`, {
          token: other.token,
          org: org.id,
          json: { foodId: chosen.foodId, portionFactor: 1, mealName: "Cena" },
        })
      ).status,
    ).toBe(404)

    // Imagen inválida → 400
    const junk = new FormData()
    junk.append("image", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), "x.jpg")
    expect(
      (await env.request("POST", "/api/food-photos", { token: other.token, org: org.id, form: junk })).status,
    ).toBe(400)
  })

  it("un cliente inactivo no registra, pero ve su historial", async () => {
    const { owner, org, client } = await setup("in")
    const C = { token: client.token, org: org.id }
    const date = todayInZone("America/Lima")
    const food = (await env.request("GET", "/api/foods?limit=1", C)).data[0]
    expect(
      (
        await env.request("POST", "/api/food-logs", {
          ...C,
          json: { date, mealName: "Cena", foodId: food.id, grams: 100 },
        })
      ).status,
    ).toBe(201)
    await env.request("PATCH", `/api/clients/${client.id}`, {
      token: owner.token,
      org: org.id,
      json: { status: "inactive" },
    })
    const me = await env.request("GET", "/api/me", { token: client.token })
    expect(me.data.memberships[0].clientStatus).toBe("inactive")
    expect(
      (
        await env.request("POST", "/api/food-logs", {
          ...C,
          json: { date, mealName: "Cena", foodId: food.id, grams: 100 },
        })
      ).status,
    ).toBe(403)
    expect((await env.request("GET", "/api/food-logs", C)).data.entries).toHaveLength(1)
  })
})
