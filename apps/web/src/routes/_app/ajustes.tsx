import { useForm } from "@tanstack/react-form"
import { createFileRoute } from "@tanstack/react-router"
import { useId } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { FieldShell, FormError, TextField } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { OrganizationZone } from "@/components/organization-zone"
import { Forbidden, PageHeader, PageShell, Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { UnsavedGuard } from "@/components/unsaved-guard"
import { errorMessage } from "@/lib/api"
import type { Org } from "@/lib/api-types"
import { isManager } from "@/lib/permissions"
import { useUpdateOrg } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/ajustes")({ component: SettingsPage })

export const settingsSchema = z.object({
  timezone: z.string().min(1, "Elige la zona horaria."),
  staffSeesAllClients: z.boolean(),
  dailyPhotoLimit: z
    .number({ error: "Escribe un número." })
    .int("Sin decimales.")
    .min(1, "Mínimo 1 foto.")
    .max(30, "Máximo 30 fotos."),
})

function timezones(current: string): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []
  const americas = all.filter((z) => z.startsWith("America/"))
  const list = americas.length
    ? americas
    : ["America/Lima", "America/Bogota", "America/Mexico_City", "America/Santiago"]
  return list.includes(current) ? list : [current, ...list]
}

function SettingsPage() {
  const { role } = useOrg()
  return isManager(role) ? <SettingsContent /> : <Forbidden />
}

const valuesOf = (org: Org) => ({
  timezone: org.timezone,
  staffSeesAllClients: org.staffSeesAllClients,
  dailyPhotoLimit: org.dailyPhotoLimit,
})

function SettingsContent() {
  const uid = useId()
  const { org, role } = useOrg()
  const update = useUpdateOrg()
  const form = useForm({
    defaultValues: valuesOf(org),
    validators: { onSubmit: settingsSchema },
    onSubmit: async ({ value, formApi }) => {
      const res = await update.mutateAsync(value).catch(() => null)
      if (res) {
        toast.success("Ajustes guardados")
        formApi.reset(valuesOf(res))
      }
    },
  })
  return (
    <PageShell>
      <PageHeader title="Ajustes" subtitle={org.name} />
      <form
        noValidate
        className="flex max-w-[560px] flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          form.handleSubmit()
        }}
      >
        <Panel title="General">
          <form.Field name="timezone">
            {(f) => (
              <FieldShell
                field={f}
                label="Zona horaria"
                hint="Define qué es «hoy» para comidas, entrenamientos y cobro."
              >
                <NativeSelect id={f.name} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)}>
                  {timezones(f.state.value).map((z) => (
                    <option key={z} value={z}>
                      {z.replace("America/", "").replaceAll("_", " ")}
                    </option>
                  ))}
                </NativeSelect>
              </FieldShell>
            )}
          </form.Field>
        </Panel>
        <Panel title="Equipo">
          <form.Field name="staffSeesAllClients">
            {(f) => (
              <label htmlFor={`${uid}-staffSeesAllClients`} className="flex items-start justify-between gap-4">
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold text-sm">Todo el equipo ve a todos los clientes</span>
                  <span className="text-muted-foreground text-xs">
                    Apagado: entrenadores y nutricionistas ven solo a sus clientes asignados.
                  </span>
                </span>
                <Switch
                  id={`${uid}-staffSeesAllClients`}
                  checked={f.state.value}
                  onCheckedChange={(v) => f.handleChange(v)}
                />
              </label>
            )}
          </form.Field>
        </Panel>
        <Panel title="Foto del plato">
          <form.Field name="dailyPhotoLimit">
            {(f) => (
              <TextField
                field={f}
                type="number"
                min={1}
                max={30}
                label="Fotos por cliente al día"
                hint="Al llegar al tope, la app le avisa al cliente."
                className="max-w-48"
              />
            )}
          </form.Field>
        </Panel>
        <FormError message={update.isError ? errorMessage(update.error) : null} />
        <form.Subscribe selector={(s) => s.isDirty && !s.isSubmitting}>
          {(dirty) => <UnsavedGuard dirty={dirty} />}
        </form.Subscribe>
        <form.Subscribe selector={(s) => [s.isDirty, s.isSubmitting] as const}>
          {([dirty, submitting]) => (
            <Button type="submit" className="self-start" disabled={!dirty || submitting}>
              {submitting ? "Guardando…" : "Guardar"}
            </Button>
          )}
        </form.Subscribe>
      </form>
      {role === "owner" ? <OrganizationZone /> : null}
    </PageShell>
  )
}
