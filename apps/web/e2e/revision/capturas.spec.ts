import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type APIRequestContext, type Browser, type Page, request, test } from "@playwright/test"

/*
 * Recorre cada pantalla con cada rol y guarda capturas en docs/revision:
 *   <escenario>/<ancho>-<tema>[-marca]/<pantalla>.jpg
 * Además anota errores de consola y desbordes horizontales en docs/revision/problemas.json.
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision")
const PASSWORD = "demo1234"
const BRANDS = { clara: "#6ee7b7", oscura: "#1e3a8a" } as const
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const

type Problem = { escenario: string; pantalla: string; variante: string; tipo: string; detalle: string }
const problems: Problem[] = []

async function apiAs(email: string, password = PASSWORD, name?: string) {
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  let r = await ctx.post("/api/auth/sign-in/email", { data: { email, password } })
  if (!r.ok() && name) r = await ctx.post("/api/auth/sign-up/email", { data: { email, password, name } })
  if (!r.ok()) throw new Error(`No entra ${email}: ${r.status()} ${await r.text()}`)
  return ctx
}

async function json<T>(ctx: APIRequestContext, path: string, org?: string, init?: { method?: string; data?: unknown }) {
  const r = await ctx.fetch(path, {
    method: init?.method ?? "GET",
    data: init?.data,
    headers: org ? { "X-Org-Id": org } : {},
  })
  if (!r.ok()) throw new Error(`${init?.method ?? "GET"} ${path}: ${r.status()} ${await r.text()}`)
  return r.status() === 204 ? (undefined as T) : ((await r.json()) as T)
}

type Me = { memberships: { org: { id: string; name: string; brand: { color: string } }; role: string }[] }

async function staffOrg(ctx: APIRequestContext) {
  const me = await json<Me>(ctx, "/api/me")
  return me.memberships.find((m) => m.role !== "client")?.org
}

/** Prepara: un admin en Gym Titan y una organización nueva vacía. */
async function prepare() {
  const owner = await apiAs("dueno@demo.pe")
  const titan = (await staffOrg(owner)) as NonNullable<Awaited<ReturnType<typeof staffOrg>>>
  const team = await json<{ person: { email: string }; role: string }[]>(owner, "/api/team", titan.id)
  const adminEmail = "admin.revision@demo.pe"
  if (!team.some((t) => t.person.email === adminEmail)) {
    const { invitation } = await json<{ invitation: { id: string } }>(owner, "/api/invitations", titan.id, {
      method: "POST",
      data: { email: adminEmail, role: "admin" },
    })
    const admin = await apiAs(adminEmail, PASSWORD, "Rosa Admin")
    await json(admin, `/api/invitations/${invitation.id}/accept`, undefined, { method: "POST" })
  }
  const emptyEmail = "vacio.revision@demo.pe"
  const empty = await apiAs(emptyEmail, PASSWORD, "Andrés Nuevo")
  if (!(await staffOrg(empty))) {
    await json(empty, "/api/orgs", undefined, { method: "POST", data: { name: "Gym Nuevo", kind: "gym" } })
  }
  // Una invitación pendiente para la pantalla pública.
  const pending = await json<{ id: string; email: string }[]>(owner, "/api/invitations", titan.id)
  let invitationId = pending.find((i) => i.email === "invitado.revision@demo.pe")?.id
  if (!invitationId) {
    const r = await json<{ invitation: { id: string } }>(owner, "/api/invitations", titan.id, {
      method: "POST",
      data: { email: "invitado.revision@demo.pe", role: "trainer" },
    })
    invitationId = r.invitation.id
  }
  // Textos largos: una clienta con nombre y objetivo muy largos, asignada al entrenador Diego.
  const LONG_NAME = "María de los Ángeles Fernández-Castañeda Villanueva de la Torre"
  let clients = await json<{ person: { id: string; name: string } }[]>(owner, "/api/clients", titan.id)
  if (!clients.some((x) => x.person.name === LONG_NAME)) {
    const { invitation } = await json<{ invitation: { id: string } }>(owner, "/api/invitations", titan.id, {
      method: "POST",
      data: { email: "larga.revision@demo.pe", role: "client" },
    })
    const longClient = await apiAs("larga.revision@demo.pe", PASSWORD, LONG_NAME)
    await json(longClient, `/api/invitations/${invitation.id}/accept`, undefined, { method: "POST" })
    clients = await json(owner, "/api/clients", titan.id)
  }
  const long = clients.find((x) => x.person.name === LONG_NAME) as { person: { id: string } }
  const staff = await json<{ person: { id: string; email: string } }[]>(owner, "/api/team", titan.id)
  await json(owner, `/api/clients/${long.person.id}`, titan.id, {
    method: "PATCH",
    data: {
      trainerId: staff.find((t) => t.person.email === "diego@demo.pe")?.person.id ?? null,
      goal: "Bajar 8 kilos antes del matrimonio de mi hermana en marzo, ganar fuerza en piernas y espalda, y correr 10 km sin parar",
      notes:
        "Lesión antigua en la rodilla derecha (menisco, 2019). Entrena de lunes a viernes a las 6:00 a. m. antes de ir a trabajar. No come mariscos.",
    },
  })
  const routinesNow = await json<{ id: string; name: string }[]>(owner, "/api/routines?templates=true", titan.id)
  const LONG_ROUTINE = "Hipertrofia de tren superior e inferior con énfasis en glúteos y espalda alta (fase 2 de 3)"
  if (!routinesNow.some((r) => r.name === LONG_ROUTINE)) {
    const exercises = await json<{ id: string }[]>(owner, "/api/exercises", titan.id)
    await json(owner, "/api/routines", titan.id, {
      method: "POST",
      data: {
        name: LONG_ROUTINE,
        description:
          "Cuatro días por semana. Subir el peso cuando completes todas las series en el tope del rango durante dos sesiones seguidas; si no, mantener. Calentar 10 minutos antes.",
        isTemplate: true,
        days: [
          {
            name: "Día 1 · Empuje con énfasis en pecho superior y hombro anterior",
            exercises: exercises.slice(0, 2).map((e) => ({
              exerciseId: e.id,
              sets: 4,
              repsMin: 8,
              repsMax: 12,
              restSeconds: 90,
              notes: "Controla la bajada en tres segundos y pausa de un segundo abajo, sin rebotar.",
            })),
          },
        ],
      },
    })
  }
  const lucia = clients.find((c) => c.person.name.startsWith("Lucía")) ?? clients[0]
  const routines = await json<{ id: string }[]>(owner, "/api/routines?templates=true", titan.id)
  const diets = await json<{ id: string }[]>(owner, "/api/diets?templates=true", titan.id)
  return {
    owner,
    titan,
    originalColor: titan.brand.color,
    invitationId,
    clientId: lucia?.person.id as string,
    longClientId: long.person.id,
    routineId: routines[0]?.id as string,
    dietId: diets[0]?.id as string,
  }
}

type Ctx = Awaited<ReturnType<typeof prepare>>
type Screen = { name: string; path: string; open?: (page: Page) => Promise<void> }

function staffScreens(c: Ctx, role: "owner" | "admin" | "trainer" | "nutritionist"): Screen[] {
  const manager = role === "owner" || role === "admin"
  // Diego (entrenador) no tiene a Lucía: usa a la clienta de texto largo, que sí es suya.
  const clientId = role === "trainer" ? c.longClientId : c.clientId
  const tabs = ["resumen", "rutina", "dieta", "entrenamientos", "comidas", "progreso", "checkins", "mensajes"]
  const list: Screen[] = [
    { name: "01-inicio", path: "/" },
    { name: "02-clientes", path: "/clientes" },
    {
      name: "03-clientes-invitar",
      path: "/clientes",
      open: async (p) => p.getByRole("button", { name: "Invitar cliente" }).click(),
    },
    ...tabs.map((t, i) => ({ name: `04-ficha-${i + 1}-${t}`, path: `/clientes/${clientId}?tab=${t}` })),
    ...(role === "owner" ? [{ name: "04-ficha-9-texto-largo", path: `/clientes/${c.longClientId}` }] : []),
    { name: "05-rutinas", path: "/rutinas" },
    { name: "06-rutina-editor", path: `/rutinas/${c.routineId}` },
    { name: "07-rutina-nueva", path: "/rutinas/nueva" },
    { name: "08-ejercicios", path: "/ejercicios" },
    {
      name: "08-ejercicio-detalle",
      path: "/ejercicios",
      open: async (p) =>
        p
          .getByRole("button", { name: /Sentadilla con barra/ })
          .first()
          .click(),
    },
    { name: "09-dietas", path: "/dietas" },
    { name: "10-dieta-editor", path: `/dietas/${c.dietId}` },
    { name: "11-dieta-nueva", path: "/dietas/nueva" },
    { name: "12-alimentos", path: "/alimentos" },
    { name: "13-mensajes", path: `/mensajes?cliente=${clientId}` },
    {
      name: "14-menu-cuenta",
      path: "/",
      open: async (p) => {
        if ((p.viewportSize()?.width ?? 0) < 768) await p.getByRole("button", { name: "Abrir menú" }).first().click()
        await p.getByRole("button", { name: /Tu cuenta/ }).click()
      },
    },
  ]
  list.push(
    { name: "21-cuenta", path: "/cuenta" },
    {
      name: "23-avisos",
      path: "/",
      open: async (p) =>
        p
          .getByRole("button", { name: /^Avisos/ })
          .first()
          .click(),
    },
  )
  if (manager) {
    list.push(
      { name: "15-equipo", path: "/equipo" },
      { name: "16-marca", path: "/marca" },
      { name: "17-ajustes", path: "/ajustes" },
    )
  } else {
    list.push({ name: "18-sin-permiso-equipo", path: "/equipo" }, { name: "19-sin-permiso-marca", path: "/marca" })
    if (role === "trainer") list.push({ name: "20-sin-permiso-cliente-ajeno", path: `/clientes/${c.clientId}` })
  }
  return list
}

const EMPTY_SCREENS: Screen[] = [
  { name: "01-inicio", path: "/" },
  { name: "02-clientes", path: "/clientes" },
  { name: "05-rutinas", path: "/rutinas" },
  { name: "08-ejercicios", path: "/ejercicios" },
  { name: "09-dietas", path: "/dietas" },
  { name: "12-alimentos", path: "/alimentos" },
  { name: "13-mensajes", path: "/mensajes" },
  { name: "15-equipo", path: "/equipo" },
  { name: "16-marca", path: "/marca" },
  { name: "17-ajustes", path: "/ajustes" },
  { name: "21-cuenta", path: "/cuenta" },
  {
    name: "22-eliminar-organizacion",
    path: "/ajustes",
    open: async (p) => p.getByRole("button", { name: "Eliminar organización" }).click(),
  },
]

function publicScreens(c: Ctx): Screen[] {
  return [
    { name: "01-entrar", path: "/entrar" },
    { name: "02-crear-cuenta", path: "/crear-cuenta" },
    { name: "03-olvide-contrasena", path: "/olvide-contrasena" },
    { name: "04-restablecer", path: "/restablecer?token=revision" },
    { name: "05-invitacion", path: `/invitacion/${c.invitationId}` },
    { name: "06-invitacion-no-existe", path: "/invitacion/no-existe" },
    { name: "07-no-encontrada", path: "/esta-pagina-no-existe" },
    { name: "08-correo-verificado", path: "/correo-verificado" },
    { name: "09-correo-enlace-vencido", path: "/correo-verificado?error=invalid_token" },
    { name: "10-entrar-tras-restablecer", path: "/entrar?aviso=contrasena-nueva" },
  ]
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined)
  await page
    .waitForFunction(() => !document.querySelector('[data-slot="skeleton"]'), undefined, { timeout: 10_000 })
    .catch(() => undefined)
  await page.waitForTimeout(250)
}

async function shoot(
  browser: Browser,
  opts: {
    scenario: string
    variant: string
    width: keyof typeof WIDTHS
    theme: (typeof THEMES)[number]
    storage?: Awaited<ReturnType<APIRequestContext["storageState"]>>
    screens: Screen[]
  },
) {
  const context = await browser.newContext({
    viewport: WIDTHS[opts.width],
    locale: "es-PE",
    timezoneId: "America/Lima",
    colorScheme: opts.theme === "oscuro" ? "dark" : "light",
    storageState: opts.storage,
  })
  await context.addInitScript(
    (t) => localStorage.setItem("easygym.theme", t),
    opts.theme === "oscuro" ? "dark" : "light",
  )
  const page = await context.newPage()
  let current = ""
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("401"))
      problems.push({
        escenario: opts.scenario,
        pantalla: current,
        variante: opts.variant,
        tipo: "consola",
        detalle: m.text(),
      })
  })
  page.on("pageerror", (e) =>
    problems.push({
      escenario: opts.scenario,
      pantalla: current,
      variante: opts.variant,
      tipo: "error",
      detalle: e.message,
    }),
  )
  const dir = join(OUT, opts.scenario, opts.variant)
  mkdirSync(dir, { recursive: true })
  for (const s of opts.screens) {
    current = s.name
    await page.goto(WEB + s.path)
    await settle(page)
    if (s.open) {
      await s.open(page).catch((e) =>
        problems.push({
          escenario: opts.scenario,
          pantalla: s.name,
          variante: opts.variant,
          tipo: "guion",
          detalle: String(e),
        }),
      )
      await page.waitForTimeout(400)
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 1)
      problems.push({
        escenario: opts.scenario,
        pantalla: s.name,
        variante: opts.variant,
        tipo: "desborde",
        detalle: `${overflow}px más ancho que la pantalla`,
      })
    await page.screenshot({ path: join(dir, `${s.name}.jpg`), fullPage: !s.open, type: "jpeg", quality: 60 })
  }
  await context.close()
}

test("capturas de revisión", async ({ browser }) => {
  const c = await prepare()
  const users = {
    owner: await apiAs("dueno@demo.pe"),
    admin: await apiAs("admin.revision@demo.pe"),
    trainer: await apiAs("diego@demo.pe"),
    nutritionist: await apiAs("nutri@demo.pe"),
    client: await apiAs("lucia@demo.pe"),
    empty: await apiAs("vacio.revision@demo.pe"),
  }
  const storage = Object.fromEntries(
    await Promise.all(Object.entries(users).map(async ([k, v]) => [k, await v.storageState()] as const)),
  ) as Record<keyof typeof users, Awaited<ReturnType<APIRequestContext["storageState"]>>>

  const only = process.env.REVISION_SOLO?.split(",")
  const want = (k: string) => !only || only.includes(k)

  try {
    for (const width of [1440, 390] as const) {
      for (const theme of THEMES) {
        if (want("publico"))
          await shoot(browser, {
            scenario: "publico",
            variant: `${width}-${theme}`,
            width,
            theme,
            screens: publicScreens(c),
          })
        for (const [brand, color] of Object.entries(BRANDS)) {
          await json(c.owner, "/api/orgs/current", c.titan.id, { method: "PATCH", data: { brandColor: color } })
          if (want("dueno"))
            await shoot(browser, {
              scenario: "dueno-demo",
              variant: `${width}-${theme}-${brand}`,
              width,
              theme,
              storage: storage.owner,
              screens: staffScreens(c, "owner"),
            })
          if (brand === "clara" && want("invitacion"))
            await shoot(browser, {
              scenario: "publico",
              variant: `${width}-${theme}-marca-${brand}`,
              width,
              theme,
              screens: publicScreens(c).filter((s) => s.name === "05-invitacion"),
            })
        }
        await json(c.owner, "/api/orgs/current", c.titan.id, { method: "PATCH", data: { brandColor: BRANDS.oscura } })
        for (const role of ["admin", "trainer", "nutritionist"] as const) {
          if (want(role))
            await shoot(browser, {
              scenario: role === "admin" ? "admin" : role === "trainer" ? "entrenador" : "nutricionista",
              variant: `${width}-${theme}`,
              width,
              theme,
              storage: storage[role],
              screens: staffScreens(c, role),
            })
        }
        if (want("cliente"))
          await shoot(browser, {
            scenario: "cliente",
            variant: `${width}-${theme}`,
            width,
            theme,
            storage: storage.client,
            screens: [{ name: "01-entra-al-panel", path: "/" }],
          })
        if (want("vacia"))
          await shoot(browser, {
            scenario: "organizacion-nueva",
            variant: `${width}-${theme}`,
            width,
            theme,
            storage: storage.empty,
            screens: EMPTY_SCREENS,
          })
      }
    }
  } finally {
    await json(c.owner, "/api/orgs/current", c.titan.id, { method: "PATCH", data: { brandColor: c.originalColor } })
    writeFileSync(join(OUT, "problemas.json"), `${JSON.stringify(problems, null, 2)}\n`)
  }
})
