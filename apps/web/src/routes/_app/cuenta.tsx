import { useForm } from "@tanstack/react-form"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  CameraIcon,
  CheckCircle2Icon,
  LaptopIcon,
  Loader2Icon,
  MailWarningIcon,
  SmartphoneIcon,
  Trash2Icon,
} from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { ConfirmButton } from "@/components/confirm-button"
import { FormError, TextField } from "@/components/form"
import { ErrorState, LoadingRows, PageHeader, PageShell, Panel } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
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
import { errorMessage, fileUrl } from "@/lib/api"
import type { Person } from "@/lib/api-types"
import { authClient } from "@/lib/auth-client"
import { type AuthErrorLike, authErrorReason, authErrorText } from "@/lib/auth-errors"
import { deviceLabel } from "@/lib/device"
import { formatDateTime } from "@/lib/format"
import { useDeleteMyPhoto, useUpdateMe, useUploadMyPhoto } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/cuenta")({ component: AccountPage })

/** Errores de Better Auth en palabras de la persona. */
export function accountErrorMessage(error: AuthErrorLike): string | null {
  return authErrorText(error)
}

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Escribe tu nombre.").max(80, "Máximo 80 caracteres."),
  phone: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\+?[\d\s-]{7,20}$/.test(v), "Escribe un número válido, por ejemplo +51 987 654 321."),
})

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]
const PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif)$/i
const MAX_PHOTO = 10 * 1024 * 1024

/** Por qué no sirve esa foto (o `null`). Windows suele mandar las HEIC sin tipo: entonces vale la extensión. */
export function photoProblem(file: File): string | null {
  const okType = file.type ? PHOTO_TYPES.includes(file.type) : PHOTO_EXT.test(file.name)
  if (!okType) return "Usa una foto JPG, PNG, WebP o HEIC."
  if (file.size > MAX_PHOTO) return "La foto pesa más de 10 MB."
  return null
}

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
        <PhotoPanel user={me.user} />
        <ProfilePanel user={me.user} />
        <EmailPanel email={me.user.email} verified={me.user.emailVerified} />
        <PasswordPanel />
        <SessionsPanel />
        <DeletePanel />
      </div>
    </PageShell>
  )
}

/** Espera a que la foto nueva cargue (hasta 5 s), para cambiar la vista previa por ella sin parpadeo. */
function preload(url: string | null): Promise<void> {
  const src = fileUrl(url)
  if (!src || typeof Image === "undefined") return Promise.resolve()
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(resolve, 5000)
    img.onload = img.onerror = () => {
      clearTimeout(timer)
      resolve()
    }
    img.src = src
  })
}

export function PhotoPanel({ user }: { user: Person }) {
  const upload = useUploadMyPhoto()
  const remove = useDeleteMyPhoto()
  const inputRef = useRef<HTMLInputElement>(null)
  const [image, setImage] = useState(user.image)
  /** La foto elegida, mientras sube (y hasta que carga la que guardó la API). */
  const [preview, setPreview] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => setImage(user.image), [user.image])
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  const busy = upload.isPending || remove.isPending
  function choose(file: File | undefined) {
    if (!file || busy) return
    remove.reset()
    const p = photoProblem(file)
    setProblem(p)
    if (p) return
    setPreview(typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : null)
    upload.mutate(file, {
      onSuccess: async (person) => {
        await preload(person.image)
        setImage(person.image)
        setPreview(null)
        toast.success("Foto guardada")
      },
      onError: () => setPreview(null),
    })
  }
  function clear() {
    upload.reset()
    setProblem(null)
    remove.mutate(undefined, {
      onSuccess: () => {
        setImage(null)
        toast.success("Foto quitada")
      },
    })
  }
  const error =
    problem ?? (upload.isError ? errorMessage(upload.error) : remove.isError ? errorMessage(remove.error) : null)
  const has = !!(preview ?? image)
  return (
    <Panel title="Foto de perfil">
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative" data-testid="photo-preview" data-state={upload.isPending ? "uploading" : "idle"}>
          <PersonAvatar name={user.name} image={preview ?? image} className="size-20 text-xl" />
          {upload.isPending ? (
            <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white">
              <Loader2Icon className="size-6 animate-spin" aria-hidden />
            </span>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-muted-foreground text-sm">
            Tus clientes y tu equipo la ven en mensajes y en el panel. JPG, PNG, WebP o HEIC, hasta 10 MB.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
              <CameraIcon aria-hidden />
              {upload.isPending ? "Subiendo…" : has ? "Cambiar foto" : "Subir foto"}
            </Button>
            {image && !upload.isPending ? (
              <ConfirmButton
                label={remove.isPending ? "Quitando…" : "Quitar"}
                icon={<Trash2Icon aria-hidden />}
                variant="ghost"
                size="sm"
                title="¿Quitar tu foto?"
                description="Volverán a verse tus iniciales."
                confirmLabel="Quitar foto"
                pending={remove.isPending}
                onConfirm={clear}
              />
            ) : null}
          </div>
          <FormError message={error} />
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={`${PHOTO_TYPES.join(",")},.heic,.heif`}
        className="sr-only"
        tabIndex={-1}
        aria-label="Elegir foto de perfil"
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ""
        }}
      />
    </Panel>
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

function EmailPanel({ email, verified }: { email: string; verified: boolean }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)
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
        {verified ? (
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

const SESSIONS_SHOWN = 5

function SessionsPanel() {
  const session = authClient.useSession()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState<"others" | "all" | null>(null)
  const [showAll, setShowAll] = useState(false)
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
          {(showAll ? list : list.slice(0, SESSIONS_SHOWN)).map((s) => {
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
          {list.length > SESSIONS_SHOWN && !showAll ? (
            <li className="pt-2">
              <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setShowAll(true)}>
                Ver las {list.length} sesiones
              </Button>
            </li>
          ) : null}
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
        setError({
          message: accountErrorMessage(res.error) ?? "",
          owner: res.error.status === 409 || authErrorReason(res.error) === "OWNS_ORGANIZATIONS",
        })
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
