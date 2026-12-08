import { useForm } from "@tanstack/react-form"
import type { ReactNode } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { FieldShell, FormError, TextField } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { DataBar, Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { UnsavedGuard } from "@/components/unsaved-guard"
import { errorMessage } from "@/lib/api"
import type { ClientDetail, ClientPatch, ClientStatus, Sex } from "@/lib/api-types"
import { formatDate, relativeDays } from "@/lib/format"
import { canManageClient } from "@/lib/permissions"
import { useTeam, useUpdateClient } from "@/lib/queries"
import { useOrg } from "@/lib/session"

const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa una fecha válida.")])

export const clientFormSchema = z.object({
  status: z.enum(["active", "inactive"]),
  endsAt: day,
  membershipEndsAt: day,
  trainerId: z.string(),
  nutritionistId: z.string(),
  goal: z.string().max(200, "Máximo 200 caracteres."),
  heightCm: z.string().refine((v) => v === "" || (Number(v) >= 80 && Number(v) <= 250), "Entre 80 y 250 cm."),
  birthDate: day,
  sex: z.enum(["", "f", "m", "x"]),
  notes: z.string().max(2000, "Máximo 2000 caracteres."),
})

export type ClientFormValues = z.infer<typeof clientFormSchema>

export function toFormValues(c: ClientDetail): ClientFormValues {
  return {
    status: c.status,
    endsAt: c.endsAt?.slice(0, 10) ?? "",
    membershipEndsAt: c.membershipEndsAt?.slice(0, 10) ?? "",
    trainerId: c.trainer?.id ?? "",
    nutritionistId: c.nutritionist?.id ?? "",
    goal: c.goal ?? "",
    heightCm: c.heightCm ? String(c.heightCm) : "",
    birthDate: c.birthDate?.slice(0, 10) ?? "",
    sex: c.sex ?? "",
    notes: c.notes ?? "",
  }
}

/** Solo lo que cada rol puede cambiar (owner/admin todo; el resto objetivo, notas y datos físicos). */
export function toPatch(v: ClientFormValues, manager: boolean): ClientPatch {
  const own: ClientPatch = {
    goal: v.goal.trim() || null,
    heightCm: v.heightCm ? Number(v.heightCm) : null,
    birthDate: v.birthDate || null,
    sex: (v.sex || null) as Sex | null,
    notes: v.notes.trim() || null,
  }
  if (!manager) return own
  return {
    ...own,
    status: v.status as ClientStatus,
    endsAt: v.status === "inactive" ? v.endsAt || null : null,
    membershipEndsAt: v.membershipEndsAt || null,
    trainerId: v.trainerId || null,
    nutritionistId: v.nutritionistId || null,
  }
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-semibold">{children}</span>
    </div>
  )
}

export function SummaryTab({ client }: { client: ClientDetail }) {
  const { role } = useOrg()
  const manager = canManageClient(role)
  const team = useTeam()
  const update = useUpdateClient(client.person.id)
  const trainers = (team.data ?? []).filter((m) => m.role === "trainer" || m.role === "owner" || m.role === "admin")
  const nutritionists = (team.data ?? []).filter((m) => m.role === "nutritionist")

  const form = useForm({
    defaultValues: toFormValues(client),
    validators: { onSubmit: clientFormSchema },
    onSubmit: async ({ value, formApi }) => {
      const res = await update.mutateAsync(toPatch(value, manager)).catch(() => null)
      if (res) {
        toast.success("Cambios guardados")
        formApi.reset(toFormValues(res))
      }
    },
  })

  return (
    <div className="flex flex-wrap items-start gap-3">
      <form
        noValidate
        className="flex flex-[2_1_420px] flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          form.handleSubmit()
        }}
      >
        {manager ? (
          <Panel title="Membresía">
            <div className="grid gap-3 sm:grid-cols-2">
              <form.Field name="status">
                {(field) => (
                  <FieldShell field={field} label="Estado">
                    <NativeSelect
                      id={field.name}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value as ClientStatus)}
                    >
                      <option value="active">Activo</option>
                      <option value="inactive">Inactivo</option>
                    </NativeSelect>
                  </FieldShell>
                )}
              </form.Field>
              <form.Subscribe selector={(s) => s.values.status}>
                {(status) =>
                  status === "inactive" ? (
                    <form.Field name="endsAt">
                      {(field) => (
                        <TextField
                          field={field}
                          type="date"
                          label="Activo hasta"
                          hint="Sigue activo hasta esa fecha. Vacío: deja de estar activo hoy."
                        />
                      )}
                    </form.Field>
                  ) : (
                    <form.Field name="membershipEndsAt">
                      {(field) => (
                        <TextField
                          field={field}
                          type="date"
                          label="Su membresía vence"
                          hint="Para avisarte cuando falten 7 días."
                        />
                      )}
                    </form.Field>
                  )
                }
              </form.Subscribe>
              <form.Field name="trainerId">
                {(field) => (
                  <FieldShell field={field} label="Entrenador">
                    <NativeSelect
                      id={field.name}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    >
                      <option value="">Sin asignar</option>
                      {trainers.map((m) => (
                        <option key={m.person.id} value={m.person.id}>
                          {m.person.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </FieldShell>
                )}
              </form.Field>
              <form.Field name="nutritionistId">
                {(field) => (
                  <FieldShell field={field} label="Nutricionista">
                    <NativeSelect
                      id={field.name}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    >
                      <option value="">Sin asignar</option>
                      {nutritionists.map((m) => (
                        <option key={m.person.id} value={m.person.id}>
                          {m.person.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </FieldShell>
                )}
              </form.Field>
            </div>
          </Panel>
        ) : null}

        <Panel title="Datos">
          <div className="grid gap-3 sm:grid-cols-2">
            <form.Field name="goal">
              {(field) => (
                <FieldShell field={field} label="Objetivo" className="sm:col-span-2">
                  <Textarea
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value.replace(/\s*\n\s*/g, " "))}
                    onBlur={field.handleBlur}
                    rows={1}
                    maxLength={200}
                    className="min-h-9 resize-none"
                    placeholder="Bajar 5 kg, ganar fuerza…"
                  />
                </FieldShell>
              )}
            </form.Field>
            <form.Field name="heightCm">
              {(field) => <TextField field={field} label="Estatura (cm)" inputMode="numeric" />}
            </form.Field>
            <form.Field name="birthDate">
              {(field) => <TextField field={field} type="date" label="Fecha de nacimiento" />}
            </form.Field>
            <form.Field name="sex">
              {(field) => (
                <FieldShell field={field} label="Sexo">
                  <NativeSelect
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value as ClientFormValues["sex"])}
                  >
                    <option value="">Sin indicar</option>
                    <option value="f">Mujer</option>
                    <option value="m">Hombre</option>
                    <option value="x">Otro</option>
                  </NativeSelect>
                </FieldShell>
              )}
            </form.Field>
            <form.Field name="notes">
              {(field) => (
                <FieldShell field={field} label="Notas del equipo" className="sm:col-span-2">
                  <Textarea
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    rows={3}
                    placeholder="Lesiones, horarios, preferencias…"
                  />
                </FieldShell>
              )}
            </form.Field>
          </div>
        </Panel>
        <FormError message={update.isError ? errorMessage(update.error) : null} />
        <form.Subscribe selector={(s) => s.isDirty && !s.isSubmitting}>
          {(dirty) => <UnsavedGuard dirty={dirty} />}
        </form.Subscribe>
        <form.Subscribe selector={(s) => [s.isDirty, s.isSubmitting] as const}>
          {([dirty, submitting]) => (
            <div className="flex gap-2">
              <Button type="submit" disabled={!dirty || submitting}>
                {submitting ? "Guardando…" : "Guardar"}
              </Button>
              {dirty ? (
                <Button type="button" variant="outline" onClick={() => form.reset()}>
                  Descartar
                </Button>
              ) : null}
            </div>
          )}
        </form.Subscribe>
      </form>

      <div className="flex flex-[1_1_260px] flex-col gap-3">
        <Panel title="Resumen">
          <Row label="Entrenador">{client.trainer?.name ?? "Sin asignar"}</Row>
          <Row label="Nutricionista">{client.nutritionist?.name ?? "Sin asignar"}</Row>
          <Row label="Rutina">{client.routine?.name ?? "Sin rutina"}</Row>
          <Row label="Dieta">{client.diet?.name ?? "Sin dieta"}</Row>
          <Row label="Último entrenamiento">{relativeDays(client.lastWorkoutAt)}</Row>
          <Row label="Última comida registrada">{relativeDays(client.lastFoodLogAt)}</Row>
          {client.status === "inactive" && client.endsAt ? (
            <Row label="Activo hasta">{formatDate(client.endsAt)}</Row>
          ) : null}
          {client.membershipEndsAt ? <Row label="Membresía vence">{formatDate(client.membershipEndsAt)}</Row> : null}
          {client.person.phone ? <Row label="Teléfono">{client.person.phone}</Row> : null}
        </Panel>
        <Panel title="Últimos 7 días">
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Rutina</span>
            <DataBar value={client.compliance.workout} label="Cumplimiento de rutina" />
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Dieta</span>
            <DataBar value={client.compliance.diet} label="Cumplimiento de dieta" />
          </div>
        </Panel>
        {client.latestCheckin ? (
          <Panel title="Último check-in">
            <Row label="Fecha">{formatDate(client.latestCheckin.date)}</Row>
            {client.latestCheckin.weightKg !== null ? <Row label="Peso">{client.latestCheckin.weightKg} kg</Row> : null}
            <Row label="Revisado">{client.latestCheckin.review ? "Sí" : "Falta revisar"}</Row>
          </Panel>
        ) : null}
      </div>
    </div>
  )
}
