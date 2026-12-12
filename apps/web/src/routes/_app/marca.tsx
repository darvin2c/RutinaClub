import { brandPalette } from "@easygym/shared"
import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useId, useState } from "react"
import { toast } from "sonner"
import { AppThemeField, ColorField, LogoField } from "@/components/brand/brand-fields"
import { PhonePreview } from "@/components/brand/phone-preview"
import { FormError } from "@/components/form"
import { Forbidden, PageHeader, PageShell, Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UnsavedGuard } from "@/components/unsaved-guard"
import { errorMessage, fileUrl } from "@/lib/api"
import { DEFAULT_BRAND_COLOR } from "@/lib/brand"
import { isManager } from "@/lib/permissions"
import { useUpdateOrg } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/marca")({ component: BrandPage })

function BrandPage() {
  const { role } = useOrg()
  return isManager(role) ? <BrandContent /> : <Forbidden />
}

function BrandContent() {
  const uid = useId()
  const { org } = useOrg()
  const update = useUpdateOrg()
  const [name, setName] = useState(org.name)
  const [color, setColor] = useState(org.brand.color)
  const [theme, setTheme] = useState<"light" | "dark">(org.brand.appTheme)

  // Si cambia la organización activa, se vuelve a lo guardado.
  useEffect(() => {
    setName(org.name)
    setColor(org.brand.color)
    setTheme(org.brand.appTheme)
  }, [org.name, org.brand.color, org.brand.appTheme])

  const palette = brandPalette(color).light
  // Lo último guardado: la respuesta del guardado manda hasta que llegue /api/me de nuevo.
  const saved = update.data?.id === org.id ? update.data : org
  const dirty = name.trim() !== saved.name || color !== saved.brand.color || theme !== saved.brand.appTheme
  const nameError = name.trim().length < 2 ? "Escribe el nombre." : null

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
            <ColorField value={color} onChange={setColor} />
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
            <AppThemeField value={theme} onChange={setTheme} />
            <FormError message={update.isError ? errorMessage(update.error) : null} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={save} disabled={!dirty || !!nameError || update.isPending}>
                {update.isPending ? "Guardando…" : "Guardar cambios"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setColor(DEFAULT_BRAND_COLOR)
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
