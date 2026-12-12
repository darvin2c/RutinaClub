import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv } from "./helpers"
import { type IaWorld, iaWorld } from "./setup-ia"

/**
 * Límites de tasa con los topes de producción (ipFactor 1): lo que llama al modelo sin tope diario propio,
 * los mensajes del chat (cada uno pasa por la detección de dolor) y los códigos de invitación por IP.
 */
let w: IaWorld
const as = (who: { token: string }) => ({ token: who.token, org: w.orgId })

beforeAll(async () => {
  w = await iaWorld("lim", { env: await createTestEnv({ ipFactor: 1 }) })
}, 60_000)

describe("límites de tasa", () => {
  it("entender pedidos: 20 por minuto por persona; la 21.ª responde 429 con Retry-After y otra persona sigue", async () => {
    const parse = (who: { token: string }) =>
      w.env.request("POST", "/api/ai/requests/parse", { ...as(who), json: { text: "Rutina de fuerza, 3 días" } })
    for (let i = 0; i < 20; i++) expect((await parse(w.trainer)).status).toBe(200)
    const over = await parse(w.trainer)
    expect(over.status).toBe(429)
    expect(over.data.error.code).toBe("limit_reached")
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0)
    // Es por persona: el resto del equipo no se ve afectado.
    expect((await parse(w.owner)).status).toBe(200)
  })

  it("mensajes del chat: 30 por minuto por persona", async () => {
    const send = (n: number) =>
      w.env.request("POST", `/api/threads/${w.client.id}/messages`, { ...as(w.client), json: { body: `Hola ${n}` } })
    for (let i = 0; i < 30; i++) expect((await send(i)).status).toBe(201)
    expect((await send(31)).status).toBe(429)
  })

  it("códigos de invitación: 30 búsquedas por IP cada 15 minutos (no se adivinan probando)", async () => {
    const look = (code: string) => w.env.request("GET", `/api/public/invitations/by-code/${code}`)
    // Las 3 invitaciones aceptadas al armar el gym ya contaron desde esta IP.
    for (let i = 0; i < 27; i++) expect((await look(`ZZZZZ${String(i).padStart(3, "0")}`)).status).toBe(404)
    const over = await look("ZZZZZ999")
    expect(over.status).toBe(429)
    expect(over.data.error.code).toBe("limit_reached")
    // Aceptar por código también cuenta.
    expect(
      (await w.env.request("POST", "/api/invitations/by-code/ZZZZZ998/accept", { token: w.client.token })).status,
    ).toBe(429)
  })
})
