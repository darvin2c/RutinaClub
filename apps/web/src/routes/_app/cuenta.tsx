import { useForm } from "@tanstack/react-form"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { CheckCircle2Icon, LaptopIcon, MailWarningIcon, SmartphoneIcon } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { FormError, TextField } from "@/components/form"
import { ErrorState, LoadingRows, PageHeader, PageShell, Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { UnsavedGuard } from "@/components/unsaved-guard"
import { errorMessage } from "@/lib/api"
import type { Person } from "@/lib/api-types"
import { authClient } from "@/lib/auth-client"
import { deviceLabel } from "@/lib/device"
import { formatDateTime } from "@/lib/format"
import { useUpdateMe } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/cuenta")({ component: AccountPage })

type AuthError = { status?: number; code?: string; message?: string } | null | undefined

/** Errores de Better Auth en palabras de la persona. */
export function accountErrorMessage(error: AuthError): string | null {
  if (!error) return null
  if (error.code === "INVALID_PASSWORD" || error.code === "INVALID_EMAIL_OR_PASSWORD")
    return "La contraseña no es correcta."
  if (error.code === "PASSWORD_TOO_SHORT") return "La contraseña nueva debe tener al menos 8 caracteres."
  if (error.code === "PASSWORD_TOO_LONG") return "La contraseña nueva es demasiado larga."
  if (error.status === 429) return "Demasiados intentos. Espera un momento y vuelve a intentar."
  if (!error.status) return "No se pudo conectar con el servidor. Revisa tu conexión."
  return error.message || "No se pudo completar. Intenta de nuevo."
}

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Escribe tu nombre.").max(80, "Máximo 80 caracteres."),
  phone: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\+?[\d\s-]{7,20}$/.test(v), "Escribe un número válido, por ejemplo +51 987 654 321."),
})

export const passwordSchema = z
  .object({
    current: z.string().min(1, "Escribe tu contraseña actual."),
    next: z.string().min(8, "Usa al menos 8 caracteres.").max(128, "Máximo 128 caracteres."),
    repeat: z.string(),
    signOutOthers: z.boolean(),
  })
  .refine((v) => v.next === v.repeat, { path: ["repeat"], message: "No coincide con la contraseña nueva." })
  .refine((v) => v.next !== v.current || v.next === "", {
    path: ["next"],
    message: "Usa una contraseña distinta a la actual.",
  })

function AccountPage() {
  const { me } = useOrg()
  return (
    <PageShell>
      <PageHeader title="Mi cuenta" subtitle={me.user.email} />
      <div className="flex max-w-[560px] flex-col gap-3">
        <ProfilePanel user={me.user} />
        <EmailPanel email={me.user.email} />
        <PasswordPanel />
        <SessionsPanel />
        <DeletePanel />
      </div>
    </PageShell>
  )
}

const profileValues = (u: Person) => ({ name: u.name, phone: u.phone ?? "" })

function ProfilePanel({ user }: { user: Person }) {
  const update = useUpdateMe()
  const form = useForm({
    defaultValues: profileValues(user),
    validators: { onSubmit: profileSchema },
    onSubmit: async ({ value, formApi }) => {
      const res = await update
        .mutateAsync({ name: value.name.trim(), phone: value.phone.trim() || null })
        .catch(() => null)
      if (res) {
        toast.success("Datos guardados")
        formApi.reset(profileValues(res))
      }
    },
  })
  return (
    <Panel title="Tus datos">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          form.handleSubmit()
        }}
      >
        <form.Field name="name">{(f) => <TextField field={f} label="Nombre" autoComplete="name" />}</form.Field>
        <form.Field name="phone">
          {(f) => (
            <TextField
              field={f}
              label="Celular"
              type="tel"
              autoComplete="tel"
              placeholder="+51 987 654 321"
              hint="Tus clientes ven un botón para escribirte por WhatsApp. Déjalo vacío si no quieres."
            />
          )}
        </form.Field>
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
    </Panel>
  )
}

function EmailPanel({ email }: { email: string }) {
  const session = authClient.useSession()
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)
  const verified = session.data?.user.emailVerified
  async function resend() {
    if (state === "sending") return
    setError(null)
    setState("sending")
    const res = await authClient.sendVerificationEmail({
      email,
      callbackURL: `${window.location.origin}/correo-verificado`,
    })
    if (res.error) {
      setState("idle")
      setError(accountErrorMessage(res.error))
      return
    }
    setState("sent")
  }
  return (
    <Panel title="Correo">
      <div className="flex flex-col gap-3">
        <p className="break-all font-semibold text-sm">{email}</p>
        {session.isPending ? null : verified ? (
          <p className="flex items-center gap-1.5 text-sm text-success">
            <CheckCircle2Icon className="size-4 shrink-0" aria-hidden />
            Verificado
          </p>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-lg bg-warning-soft p-3 text-sm">
            <p className="flex items-start gap-1.5 text-warning">
              <MailWarningIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>Aún no confirmas tu correo. Lo necesitas para recuperar tu contraseña si la olvidas.</span>
            </p>
            {state === "sent" ? (
              <p className="text-foreground">Te enviamos el enlace. Revisa tu bandeja (y la de spam).</p>
            ) : (
              <Button variant="outline" size="sm" onClick={resend} disabled={state === "sending"}>
                {state === "sending" ? "Enviando…" : "Enviarme el enlace"}
              </Button>
            )}
          </div>
        )}
        <FormError message={error} />
      </div>
    </Panel>
  )
}

function PasswordPanel() {
  const uid = useId()
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const form = useForm({
    defaultValues: { current: "", next: "", repeat: "", signOutOthers: true },
    validators: { onSubmit: passwordSchema },
    onSubmit: async ({ value, formApi }) => {
      setError(null)
      const res = await authClient.changePassword({
        currentPassword: value.current,
        newPassword: value.next,
        revokeOtherSessions: value.signOutOthers,
      })
      if (res.error) {
        setError(accountErrorMessage(res.error))
        return
      }
      formApi.reset()
      queryClient.invalidateQueries({ queryKey: ["sessions"] })
      toast.success(value.signOutOthers ? "Contraseña cambiada. Cerramos tus otras sesiones." : "Contraseña cambiada")
    },
  })
  return (
    <Panel title="Contraseña">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          form.handleSubmit()
        }}
      >
        <form.Field name="current">
          {(f) => <TextField field={f} label="Contraseña actual" type="password" autoComplete="current-password" />}
        </form.Field>
        <form.Field name="next">
          {(f) => (
            <TextField
              field={f}
              label="Contraseña nueva"
              type="password"
              autoComplete="new-password"
              hint="Al menos 8 caracteres."
            />
          )}
        </form.Field>
        <form.Field name="repeat">
          {(f) => (
            <TextField field={f} label="Repite la contraseña nueva" type="password" autoComplete="new-password" />
          )}
        </form.Field>
        <form.Field name="signOutOthers">
          {(f) => (
            <label htmlFor={`${uid}-others`} className="flex items-center gap-2 text-sm">
              <Checkbox
                id={`${uid}-others`}
                checked={f.state.value}
                onCheckedChange={(v) => f.handleChange(v === true)}
              />
              Cerrar sesión en mis otros dispositivos
            </label>
          )}
        </form.Field>
        <FormError message={error} />
        <form.Subscribe selector={(s) => s.isDirty && !s.isSubmitting}>
          {(dirty) => <UnsavedGuard dirty={dirty} />}
        </form.Subscribe>
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(submitting) => (
            <Button type="submit" className="self-start" disabled={submitting}>
              {submitting ? "Cambiando…" : "Cambiar contraseña"}
            </Button>
          )}
        </form.Subscribe>
      </form>
    </Panel>
  )
}

type SessionRow = { id: string; token: string; userAgent?: string | null; updatedAt: Date | string }

function SessionsPanel() {
  const session = authClient.useSession()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState<"others" | "all" | null>(null)
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => {
      const res = await authClient.listSessions()
      if (res.error) throw new Error(accountErrorMessage(res.error) ?? "No se pudo cargar.")
      return (res.data ?? []) as SessionRow[]
    },
  })
  const currentToken = session.data?.session.token
  const list = [...(sessions.data ?? [])].sort((a, b) =>
    a.token === currentToken ? -1 : b.token === currentToken ? 1 : +new Date(b.updatedAt) - +new Date(a.updatedAt),
  )
  const others = list.filter((s) => s.token !== currentToken).length

  async function closeOthers() {
    if (busy) return
    setBusy("others")
    const res = await authClient.revokeOtherSessions()
    setBusy(null)
    if (res.error) {
      toast.error(accountErrorMessage(res.error))
      return
    }
    toast.success("Cerramos tus otras sesiones")
    sessions.refetch()
  }
  async function closeAll() {
    if (busy) return
    setBusy("all")
    const res = await authClient.revokeSessions()
    if (res.error) {
      setBusy(null)
      toast.error(accountErrorMessage(res.error))
      return
    }
    queryClient.clear()
    navigate({ to: "/entrar", search: { aviso: "sesiones" } })
  }

  return (
    <Panel title="Dónde tienes la sesión abierta">
      {sessions.isPending ? (
        <LoadingRows rows={2} />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />
      ) : (
        <ul className="flex flex-col divide-y">
          {list.map((s) => {
            const label = deviceLabel(s.userAgent)
            const Icon = /App|Android|iPhone/.test(label) ? SmartphoneIcon : LaptopIcon
            return (
              <li key={s.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold text-sm">{label}</span>
                  <span className="text-muted-foreground text-xs">
                    {s.token === currentToken
                      ? "Este dispositivo"
                      : `Última vez: ${formatDateTime(new Date(s.updatedAt).toISOString())}`}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={closeOthers} disabled={!!busy || others === 0}>
          {busy === "others" ? "Cerrando…" : "Cerrar las demás"}
        </Button>
        <Button variant="ghost" onClick={closeAll} disabled={!!busy}>
          {busy === "all" ? "Cerrando…" : "Cerrar sesión en todos lados"}
        </Button>
      </div>
    </Panel>
  )
}

function DeletePanel() {
  const { memberships } = useOrg()
  const owned = memberships.filter((m) => m.role === "owner")
  const [open, setOpen] = useState(false)
  return (
    <Panel title="Eliminar cuenta" className="border-danger/30">
      <p className="text-muted-foreground text-sm">
        Se borran tu nombre, correo y acceso. Lo que hiciste en cada organización (rutinas, dietas, mensajes) queda sin
        tu nombre. No se puede deshacer.
      </p>
      {owned.length > 0 ? (
        <div className="rounded-lg bg-warning-soft p-3 text-sm">
          <p className="text-warning">
            {owned.map((m) => m.org.name).join(", ")} {owned.length > 1 ? "están" : "está"} a tu nombre. Antes de
            eliminar tu cuenta, pasa la organización a otra persona o elimínala.
          </p>
          <Link to="/ajustes" hash="organizacion" className="mt-1 inline-block font-semibold text-primary">
            Ir a Ajustes › Organización
          </Link>
        </div>
      ) : null}
      <Button variant="destructive" className="self-start" onClick={() => setOpen(true)}>
        Eliminar mi cuenta
      </Button>
      <DeleteAccountDialog open={open} onOpenChange={setOpen} />
    </Panel>
  )
}

/** También se usa en "Crea tu organización", para quien ya no tiene organización. */
export function DeleteAccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<{ message: string; owner: boolean } | null>(null)
  const form = useForm({
    defaultValues: { password: "" },
    validators: { onSubmit: z.object({ password: z.string().min(1, "Escribe tu contraseña.") }) },
    onSubmit: async ({ value }) => {
      setError(null)
      const res = await authClient.deleteUser({ password: value.password })
      if (res.error) {
        setError({ message: accountErrorMessage(res.error) ?? "", owner: res.error.status === 409 })
        return
      }
      queryClient.clear()
      navigate({ to: "/entrar", search: { aviso: "cuenta-eliminada" } })
    },
  })
  function close(v: boolean) {
    if (!v) {
      form.reset()
      setError(null)
    }
    onOpenChange(v)
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Eliminar tu cuenta?</DialogTitle>
          <DialogDescription>Escribe tu contraseña para confirmar. No se puede deshacer.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <form.Field name="password">
            {(f) => <TextField field={f} label="Contraseña" type="password" autoComplete="current-password" />}
          </form.Field>
          {error ? (
            <div role="alert" className="flex flex-col gap-1 rounded-lg bg-danger-soft px-3 py-2 text-danger text-sm">
              <span>{error.message}</span>
              {error.owner ? (
                <Link to="/ajustes" hash="organizacion" className="font-semibold text-primary">
                  Ir a Ajustes › Organización
                </Link>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancelar
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(submitting) => (
                <Button type="submit" variant="destructive" disabled={submitting}>
                  {submitting ? "Eliminando…" : "Eliminar mi cuenta"}
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
