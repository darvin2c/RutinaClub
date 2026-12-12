import { useForm } from "@tanstack/react-form"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router"
import { DumbbellIcon, UserRoundIcon } from "lucide-react"
import { useState } from "react"
import { z } from "zod"
import { AuthLayout } from "@/components/auth-layout"
import { FormError, TextField } from "@/components/form"
import { Button } from "@/components/ui/button"
import { api, errorMessage } from "@/lib/api"
import type { Org, OrgKind } from "@/lib/api-types"
import { authClient } from "@/lib/auth-client"
import { meQueryOptions, refreshMe, staffMemberships, storeOrg, useMe } from "@/lib/session"
import { cn } from "@/lib/utils"
import { DeleteAccountDialog } from "./_app/cuenta"

export const createOrgSchema = z.object({
  name: z.string().trim().min(2, "Escribe el nombre."),
  kind: z.enum(["gym", "trainer"]),
})

export const Route = createFileRoute("/crear-organizacion")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions)
    if (!me) throw redirect({ to: "/entrar", search: { redirect: location.href } })
  },
  component: CreateOrgPage,
})

const KINDS: { kind: Exclude<OrgKind, "personal">; title: string; text: string; icon: typeof DumbbellIcon }[] = [
  { kind: "gym", title: "Gym", text: "Con equipo: entrenadores y nutricionistas.", icon: DumbbellIcon },
  { kind: "trainer", title: "Entrenador", text: "Trabajas por tu cuenta con tus clientes.", icon: UserRoundIcon },
]

function CreateOrgPage() {
  const me = useMe()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const hasStaff = staffMemberships(me.data).length > 0
  const onlyClient = !hasStaff && (me.data?.memberships.length ?? 0) > 0
  const [deleting, setDeleting] = useState(false)

  async function signOut() {
    await authClient.signOut().catch(() => undefined)
    queryClient.clear()
    navigate({ to: "/entrar" })
  }

  const create = useMutation({
    mutationFn: (input: z.infer<typeof createOrgSchema>) =>
      api<Org>("/api/orgs", { method: "POST", body: input, org: false }),
    onSuccess: async (org) => {
      storeOrg(org.id)
      await refreshMe(queryClient).catch(() => null)
      navigate({ to: "/" })
    },
  })

  const form = useForm({
    defaultValues: { name: "", kind: "gym" as Exclude<OrgKind, "personal"> },
    validators: { onSubmit: createOrgSchema },
    onSubmit: ({ value }) => create.mutateAsync({ name: value.name.trim(), kind: value.kind }).catch(() => undefined),
  })

  return (
    <AuthLayout
      title="Crea tu organización"
      subtitle={
        onlyClient
          ? "Tu cuenta es de cliente: tu rutina y tu dieta están en la app. Si además tienes un gym o entrenas a otros, créalo aquí."
          : "Tus clientes, rutinas y dietas se manejan en la app; en este panel ves los reportes e invitas a tu equipo."
      }
      footer={
        hasStaff ? (
          <Link to="/" className="font-semibold text-primary">
            Volver al panel
          </Link>
        ) : (
          <span className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <button type="button" className="font-semibold text-primary" onClick={signOut}>
              Cerrar sesión
            </button>
            <button type="button" className="font-semibold text-danger" onClick={() => setDeleting(true)}>
              Eliminar mi cuenta
            </button>
            <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} />
          </span>
        )
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          form.handleSubmit()
        }}
      >
        <form.Field name="kind">
          {(field) => (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 font-semibold text-sm">¿Qué eres?</legend>
              <div className="grid grid-cols-2 gap-2">
                {KINDS.map(({ kind, title, text, icon: Icon }) => (
                  <label
                    key={kind}
                    className={cn(
                      "flex cursor-pointer flex-col gap-1 rounded-xl border p-3 text-sm has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                      field.state.value === kind ? "border-primary bg-primary-soft text-primary-soft-foreground" : "",
                    )}
                  >
                    <input
                      type="radio"
                      name="kind"
                      value={kind}
                      checked={field.state.value === kind}
                      onChange={() => field.handleChange(kind)}
                      className="sr-only"
                    />
                    <Icon className="size-4" aria-hidden />
                    <span className="font-bold">{title}</span>
                    <span className="text-muted-foreground text-xs">{text}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </form.Field>
        <form.Field name="name">
          {(field) => <TextField field={field} label="Nombre" placeholder="Gym Titan" />}
        </form.Field>
        <FormError message={create.isError ? errorMessage(create.error) : null} />
        <Button type="submit" size="lg" disabled={create.isPending}>
          {create.isPending ? "Creando…" : "Crear"}
        </Button>
      </form>
    </AuthLayout>
  )
}
