import { brandPalette, normalizeBrandColor } from "@easygym/shared"
import { createFileRoute } from "@tanstack/react-router"
import { ImageUpIcon, Trash2Icon } from "lucide-react"
import { type DragEvent, useEffect, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { PhonePreview } from "@/components/brand/phone-preview"
import { FormError } from "@/components/form"
import { Forbidden, PageHeader, PageShell, Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UnsavedGuard } from "@/components/unsaved-guard"
import { errorMessage, fileUrl } from "@/lib/api"
import { brandWarning, DEFAULT_BRAND_COLOR, SUGGESTED_COLORS } from "@/lib/brand"
import { isManager } from "@/lib/permissions"
import { useDeleteLogo, useUpdateOrg, useUploadLogo } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/_app/marca")({ component: BrandPage })

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/heic"]
const MAX_LOGO = 10 * 1024 * 1024

export function logoProblem(file: File): string | null {
  if (!LOGO_TYPES.includes(file.type)) return "Usa una imagen PNG, JPG, WebP o SVG."
  if (file.size > MAX_LOGO) return "La imagen pesa más de 10 MB."
  return null
}

function BrandPage() {
  const { role } = useOrg()
  return isManager(role) ? <BrandContent /> : <Forbidden />
}

function LogoField() {
  const { org } = useOrg()
  const upload = useUploadLogo()
  const remove = useDeleteLogo()
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const logo = fileUrl(org.brand.logoUrl)

  function send(file: File | undefined) {
    if (!file) return
    const p = logoProblem(file)
    setProblem(p)
    if (p) return
    upload.mutate(file, { onSuccess: () => toast.success("Logo guardado") })
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setOver(false)
    send(e.dataTransfer.files[0])
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-bold text-sm">Logo</span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          disabled={upload.isPending}
          className={cn(
            "flex h-[88px] flex-1 items-center justify-center gap-2 rounded-xl border border-input-border border-dashed bg-muted px-3 text-muted-foreground text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            over && "border-primary bg-primary-soft",
          )}
        >
          {logo ? (
            <img src={logo} alt={`Logo de ${org.name}`} className="max-h-16 max-w-full object-contain" />
          ) : (
            <>
              <ImageUpIcon className="size-4" aria-hidden />
              {upload.isPending ? "Subiendo…" : "Suelta aquí el logo o toca para elegirlo"}
            </>
          )}
        </button>
        {logo ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Quitar logo"
            disabled={remove.isPending}
            onClick={() => remove.mutate(undefined, { onSuccess: () => toast.success("Logo quitado") })}
          >
            <Trash2Icon />
          </Button>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept={LOGO_TYPES.join(",")}
        className="sr-only"
        aria-label="Elegir logo"
        onChange={(e) => {
          send(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      <FormError
        message={
          problem ?? (upload.isError ? errorMessage(upload.error) : remove.isError ? errorMessage(remove.error) : null)
        }
      />
    </div>
  )
}

function BrandContent() {
  const uid = useId()
  const { org } = useOrg()
  const update = useUpdateOrg()
  const [name, setName] = useState(org.name)
  const [color, setColor] = useState(org.brand.color)
  const [hexText, setHexText] = useState(org.brand.color)
  const [theme, setTheme] = useState<"light" | "dark">(org.brand.appTheme)

  // Si cambia la organización activa, se vuelve a lo guardado.
  useEffect(() => {
    setName(org.name)
    setColor(org.brand.color)
    setHexText(org.brand.color)
    setTheme(org.brand.appTheme)
  }, [org.name, org.brand.color, org.brand.appTheme])

  const palette = brandPalette(color).light
  const warning = brandWarning(color)
  // Lo último guardado: la respuesta del guardado manda hasta que llegue /api/me de nuevo.
  const saved = update.data?.id === org.id ? update.data : org
  const dirty = name.trim() !== saved.name || color !== saved.brand.color || theme !== saved.brand.appTheme
  const nameError = name.trim().length < 2 ? "Escribe el nombre." : null

  function pick(hex: string) {
    setColor(hex)
    setHexText(hex)
  }

  function save() {
    if (nameError) return
    update.mutate(
      { name: name.trim(), brandColor: color, appTheme: theme },
      { onSuccess: () => toast.success("Marca guardada") },
    )
  }

  return (
    <PageShell>
      <UnsavedGuard dirty={dirty && !update.isPending} />
      <PageHeader title="Marca" subtitle="Tus clientes ven la app con tu nombre, tu logo y tu color." />
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 max-w-[560px] flex-[1_1_380px] flex-col gap-3">
          <Panel className="gap-5 p-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${uid}-org-name`} className="font-bold">
                Nombre visible
              </Label>
              <Input
                id={`${uid}-org-name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={nameError ? true : undefined}
              />
              {nameError ? <p className="text-danger text-xs">{nameError}</p> : null}
            </div>
            <LogoField />
            <fieldset className="flex flex-col gap-2.5">
              <legend className="mb-2.5 font-bold text-sm">Color de la marca</legend>
              <div className="flex flex-wrap items-center gap-1.5">
                {SUGGESTED_COLORS.map((s) => {
                  const on = s.hex === color
                  return (
                    <button
                      key={s.hex}
                      type="button"
                      aria-label={s.label}
                      aria-pressed={on}
                      title={s.label}
                      onClick={() => pick(s.hex)}
                      className="size-9 rounded-full border-2 border-white outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      style={{ background: s.hex, boxShadow: on ? "0 0 0 2px #181818" : "0 0 0 1px #d4d4d4" }}
                    />
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-muted-foreground">
                <input
                  type="color"
                  value={color}
                  aria-label="Elegir otro color"
                  onChange={(e) => pick(e.target.value.toLowerCase())}
                  className="size-9 cursor-pointer rounded-lg border border-input-border bg-background p-0.5"
                />
                Otro color ·
                <Input
                  aria-label="Código del color"
                  value={hexText}
                  onChange={(e) => {
                    setHexText(e.target.value)
                    const hex = normalizeBrandColor(e.target.value)
                    if (hex) setColor(hex)
                  }}
                  className="h-8 w-28 font-bold uppercase tabular-nums"
                />
              </div>
              {warning ? (
                <p
                  aria-live="polite"
                  className="rounded-lg bg-warning-soft px-3 py-2.5 text-[13px] text-warning leading-snug"
                >
                  {warning}
                </p>
              ) : null}
            </fieldset>
            <div className="flex flex-col gap-2">
              <span className="font-bold text-sm">Así queda</span>
              <div
                className="flex flex-wrap items-center gap-2.5 rounded-xl border bg-canvas p-3.5"
                data-testid="brand-sample"
              >
                <span
                  className="flex h-9 items-center rounded-lg px-3.5 font-semibold text-sm"
                  style={{ background: palette.fill, color: palette.fillForeground }}
                >
                  Botón principal
                </span>
                <span
                  className="flex h-8 items-center rounded-full px-3 font-bold text-[13px]"
                  style={{ background: palette.soft, color: palette.softForeground }}
                >
                  Seleccionado
                </span>
                <span className="font-bold text-sm underline" style={{ color: palette.primary }}>
                  Enlace de acción
                </span>
              </div>
              <p className="text-muted-foreground text-xs leading-normal">
                Cualquier color vale: el texto se ajusta solo para que se lea. El color va en lo que se toca; los
                grises, los estados y los nombres no cambian.
              </p>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-bold text-sm">Fondo de la app de tus clientes</legend>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["light", "Claro", "#f4f4f4", "#d4d4d4"],
                    ["dark", "Oscuro", "#111111", "#303030"],
                  ] as const
                ).map(([key, text, swatch, edge]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={theme === key}
                    onClick={() => setTheme(key)}
                    className={cn(
                      "flex h-12 items-center justify-center gap-2 rounded-lg bg-background font-bold text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      theme === key ? "border-2 border-primary" : "border border-input",
                    )}
                  >
                    <span
                      className="size-[18px] rounded-md"
                      style={{ background: swatch, border: `1px solid ${edge}` }}
                    />
                    {text}
                  </button>
                ))}
              </div>
            </fieldset>
            <FormError message={update.isError ? errorMessage(update.error) : null} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={save} disabled={!dirty || !!nameError || update.isPending}>
                {update.isPending ? "Guardando…" : "Guardar cambios"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  pick(DEFAULT_BRAND_COLOR)
                  setTheme("light")
                }}
              >
                Volver al de fábrica
              </Button>
            </div>
          </Panel>
        </div>
        <section className="flex flex-[0_1_380px] flex-col items-center gap-3" aria-label="Vista previa">
          <PhonePreview color={color} theme={theme} orgName={name} logoUrl={fileUrl(org.brand.logoUrl)} />
          <span className="text-muted-foreground text-xs">Vista previa de la app de tus clientes</span>
        </section>
      </div>
    </PageShell>
  )
}
