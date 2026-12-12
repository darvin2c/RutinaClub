import { useForm } from "@tanstack/react-form"
import { createFileRoute } from "@tanstack/react-router"
import { useId } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { FieldShell, FormError, TextField } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { DistrictField, recognizedDistrict } from "@/components/onboarding/district-input"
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
  district: z.string().trim().max(80, "Usa menos de 80 letras."),
  autoApproveEquipmentSwaps: z.boolean(),
  catalogEnabled: z.boolean(),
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
  district: org.district ?? "",
  autoApproveEquipmentSwaps: org.autoApproveEquipmentSwaps,
  catalogEnabled: org.catalogEnabled,
})

export function SettingsContent() {
  const uid = useId()
  const { org, role } = useOrg()
  const update = useUpdateOrg()
  const form = useForm({
    defaultValues: valuesOf(org),
    validators: { onSubmit: settingsSchema },
    onSubmit: async ({ value, formApi }) => {
      const district = value.district.trim()
      const res = await update
        .mutateAsync({ ...value, district: district ? (recognizedDistrict(district) ?? district) : null })
        .catch(() => null)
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
          <form.Field name="district">{(f) => <DistrictField field={f} />}</form.Field>
        </Panel>
        <Panel title="Equipo">
          <form.Field name="staffSeesAllClients">
            {(f) => (
              <SwitchRow
                id={`${uid}-staffSeesAllClients`}
                title="Todo el equipo ve a todos los clientes"
                text="Apagado: entrenadores y nutricionistas ven solo a sus clientes asignados."
                checked={f.state.value}
                onChange={(v) => f.handleChange(v)}
              />
            )}
          </form.Field>
        </Panel>
        <Panel title="Pedidos de cambio">
          <form.Field name="autoApproveEquipmentSwaps">
            {(f) => (
              <SwitchRow
                id={`${uid}-autoApproveEquipmentSwaps`}
                title="Reemplazos simples de equipo, sin esperar"
                text="Si a un cliente le falta un equipo hoy y la IA lo cambia por un ejercicio del mismo movimiento, se aplica solo por ese día y el profesional lo ve como «aplicado solo». Con dolor, una lesión o un cambio permanente siempre decide el profesional. Apagado: todo espera su aprobación."
                checked={f.state.value}
                onChange={(v) => f.handleChange(v)}
              />
            )}
          </form.Field>
        </Panel>
        {org.kind === "gym" ? (
          <Panel title="Catálogo de profesionales">
            <form.Field name="catalogEnabled">
              {(f) => (
                <SwitchRow
                  id={`${uid}-catalogEnabled`}
                  title="Recibir clientes del catálogo"
                  text="Tus entrenadores y nutricionistas pueden atender desde el gym a quien los contrate en el catálogo de la app. Esa persona entra como cliente del gym y cuenta como usuario del gym ese mes. Apagado: solo aceptan clientes en sus espacios propios."
                  checked={f.state.value}
                  onChange={(v) => f.handleChange(v)}
                />
              )}
            </form.Field>
          </Panel>
        ) : null}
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

function SwitchRow({
  id,
  title,
  text,
  checked,
  onChange,
}: {
  id: string
  title: string
  text: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label htmlFor={id} className="flex items-start justify-between gap-4">
      <span className="flex flex-col gap-0.5">
        <span className="font-semibold text-sm">{title}</span>
        <span className="text-muted-foreground text-xs">{text}</span>
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </label>
  )
}
