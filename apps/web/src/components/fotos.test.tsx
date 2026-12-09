import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { HttpResponse, http } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MessageThread } from "@/components/message-thread"
import { NotificationsBell } from "@/components/notifications-bell"
import { PersonAvatar } from "@/components/person-avatar"
import { PhotoPanel, photoProblem } from "@/routes/_app/cuenta"
import { renderWithOrg } from "@/test/render"
import { mock } from "@/test/setup"

const AVATAR = "http://localhost:8787/api/avatars/u_lucia/0193abcd-foto.jpg"
const avatarOf = (root: HTMLElement) => root.querySelector("[data-slot=person-avatar]") as HTMLElement
const imgOf = (root: HTMLElement) => root.querySelector("[data-slot=person-avatar] img") as HTMLImageElement | null

describe("avatar de persona", () => {
  it("sin foto muestra las iniciales", () => {
    const { container } = render(<PersonAvatar name="Lucía Paredes" image={null} />)
    expect(avatarOf(container)).toHaveTextContent("LP")
    expect(imgOf(container)).toBeNull()
  })

  it("con foto la pinta sobre las iniciales cuando carga, y si falla vuelve a las iniciales", () => {
    const { container, rerender } = render(<PersonAvatar name="Lucía Paredes" image={AVATAR} />)
    const img = imgOf(container) as HTMLImageElement
    expect(img).toHaveAttribute("src", AVATAR)
    expect(img).toHaveAttribute("data-state", "loading")
    expect(avatarOf(container)).toHaveTextContent("LP")
    fireEvent.load(img)
    expect(img).toHaveAttribute("data-state", "ready")

    // Otra persona sin acceso o la foto borrada (404): quedan las iniciales.
    fireEvent.error(img)
    expect(imgOf(container)).toBeNull()
    expect(avatarOf(container)).toHaveTextContent("LP")

    // Una foto nueva se vuelve a intentar aunque la anterior falló.
    rerender(<PersonAvatar name="Lucía Paredes" image={`${AVATAR}?v=2`} />)
    expect(imgOf(container)).toHaveAttribute("src", `${AVATAR}?v=2`)
  })

  it("una ruta relativa de la API va a la URL de la API", () => {
    const { container } = render(<PersonAvatar name="Ana" image="/api/avatars/u_1/x.jpg" />)
    expect(imgOf(container)).toHaveAttribute("src", "http://localhost:8787/api/avatars/u_1/x.jpg")
  })
})

describe("foto de perfil en Mi cuenta", () => {
  const OriginalImage = globalThis.Image
  beforeEach(() => {
    // jsdom no carga imágenes: la precarga de la foto nueva termina al instante.
    globalThis.Image = class {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_: string) {
        queueMicrotask(() => this.onload?.())
      }
    } as unknown as typeof Image
  })
  afterEach(() => {
    globalThis.Image = OriginalImage
    vi.restoreAllMocks()
  })

  const file = (name: string, type: string, size = 2048) => new File([new Uint8Array(size)], name, { type })

  it("acepta JPG, PNG, WebP y HEIC (aunque llegue sin tipo) hasta 10 MB", () => {
    expect(photoProblem(file("a.jpg", "image/jpeg"))).toBeNull()
    expect(photoProblem(file("a.webp", "image/webp"))).toBeNull()
    expect(photoProblem(file("IMG_0001.HEIC", ""))).toBeNull()
    expect(photoProblem(file("a.gif", "image/gif"))).toBe("Usa una foto JPG, PNG, WebP o HEIC.")
    expect(photoProblem(file("a.pdf", ""))).toBe("Usa una foto JPG, PNG, WebP o HEIC.")
    expect(photoProblem(file("a.png", "image/png", 10 * 1024 * 1024 + 1))).toBe("La foto pesa más de 10 MB.")
  })

  async function setup() {
    const db = mock.ref.db
    const me = db.users.find((u) => u.id === "u_owner")
    if (!me) throw new Error("sin dueño")
    const r = await renderWithOrg(<PhotoPanel user={{ ...me, image: me.image }} />)
    return { ...r, me }
  }

  it("sube la foto, muestra que está subiendo y luego la deja", async () => {
    // La respuesta llega cuando la soltamos, para ver el estado "subiendo". (Con MSW, un handler que tarda
    // corta el cuerpo multipart en Node; por eso aquí se controla `fetch` directo.)
    let release: () => void = () => {}
    const real = globalThis.fetch
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      if (String(input).endsWith("/api/me/photo") && init?.method === "PUT")
        return new Promise((resolve) => {
          release = () =>
            resolve(
              HttpResponse.json({
                id: "u_owner",
                name: "Darvin C.",
                email: "dueno@demo.pe",
                phone: null,
                image: AVATAR,
              }),
            )
        })
      return real(input, init)
    })
    const { container } = await setup()
    expect(screen.getByRole("button", { name: "Subir foto" })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Elegir foto de perfil"), {
      target: { files: [file("yo.jpg", "image/jpeg")] },
    })
    expect(await screen.findByRole("button", { name: "Subiendo…" })).toBeDisabled()
    expect(screen.getByTestId("photo-preview")).toHaveAttribute("data-state", "uploading")
    release()
    expect(await screen.findByRole("button", { name: "Cambiar foto" })).toBeEnabled()
    await waitFor(() => expect(imgOf(container)).toHaveAttribute("src", AVATAR))
    expect(screen.getByTestId("photo-preview")).toHaveAttribute("data-state", "idle")
  })

  it("no sube un archivo que no es foto y explica por qué", async () => {
    const put = vi.fn()
    mock.server.use(http.put("http://localhost:8787/api/me/photo", put))
    await setup()
    // Saltándose el filtro del selector (p. ej. "Todos los archivos").
    fireEvent.change(screen.getByLabelText("Elegir foto de perfil"), {
      target: { files: [file("a.gif", "image/gif")] },
    })
    expect(await screen.findByText("Usa una foto JPG, PNG, WebP o HEIC.")).toBeInTheDocument()
    expect(put).not.toHaveBeenCalled()
  })

  it("si la API la rechaza, lo dice y vuelve a la foto de antes", async () => {
    mock.server.use(
      http.put("http://localhost:8787/api/me/photo", () =>
        HttpResponse.json({ error: { code: "invalid", message: "No pudimos leer esa imagen." } }, { status: 400 }),
      ),
    )
    const { user, container } = await setup()
    await user.upload(screen.getByLabelText("Elegir foto de perfil"), file("yo.png", "image/png"))
    expect(await screen.findByText("No pudimos leer esa imagen.")).toBeInTheDocument()
    expect(imgOf(container)).toBeNull()
    expect(screen.getByRole("button", { name: "Subir foto" })).toBeEnabled()
  })

  it("quita la foto después de confirmar", async () => {
    const owner = mock.ref.db.users.find((u) => u.id === "u_owner")
    if (owner) owner.image = AVATAR
    const { user, container } = await setup()
    expect(imgOf(container)).toHaveAttribute("src", AVATAR)
    await user.click(screen.getByRole("button", { name: "Quitar" }))
    const dialog = await screen.findByRole("alertdialog")
    await user.click(within(dialog).getByRole("button", { name: "Quitar foto" }))
    await waitFor(() => expect(imgOf(container)).toBeNull())
    expect(avatarOf(container)).toHaveTextContent("DC")
    expect(owner?.image).toBeNull()
  })
})

describe("fotos en mensajes y avisos", () => {
  it("cada tanda de mensajes lleva la cara de quien escribió", async () => {
    const lucia = mock.ref.db.users.find((u) => u.id === "u_lucia")
    if (lucia) lucia.image = AVATAR
    await renderWithOrg(<MessageThread clientId="u_lucia" clientName="Lucía Paredes" />)
    const items = await screen.findAllByTestId("chat-message")
    const faces = items.map((li) => li.querySelector("[data-slot=person-avatar] img")?.getAttribute("src"))
    expect(faces).toContain(AVATAR)
  })

  it("el aviso de un mensaje muestra la cara del cliente", async () => {
    const lucia = mock.ref.db.users.find((u) => u.id === "u_lucia")
    if (lucia) lucia.image = AVATAR
    const { user } = await renderWithOrg(<NotificationsBell />)
    await user.click(await screen.findByRole("button", { name: /avisos/i }))
    const item = (await screen.findByText("Mensaje de Lucía Paredes")).closest("button") as HTMLElement
    expect(item.querySelector("[data-slot=person-avatar] img")).toHaveAttribute("src", AVATAR)
    // El de membresía de Piero (sin foto) muestra sus iniciales.
    const other = screen.getByText("Membresía por vencer").closest("button") as HTMLElement
    expect(avatarOf(other)).toHaveTextContent("PV")
  })
})
