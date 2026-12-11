import { useForm } from "@tanstack/react-form"
import { CheckIcon, CopyIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { FieldShell, FormError, TextField } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { errorMessage } from "@/lib/api"
import type { Role } from "@/lib/api-types"
import { ROLE_LABEL } from "@/lib/format"
import { invitableRoles } from "@/lib/permissions"
import { useInvite } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const inviteSchema = z.object({
  email: z.email("Escribe un correo válido."),
  role: z.enum(["owner", "admin", "trainer", "nutritionist", "client"]),
})

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success("Enlace copiado")
  } catch {
    toast.error("No se pudo copiar. Selecciona el enlace y cópialo.")
  }
}

export function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex gap-2">
      <Input readOnly value={link} aria-label="Enlace de la invitación" onFocus={(e) => e.currentTarget.select()} />
      <Button
        type="button"
        variant="outline"
        onClick={async () => {
          await copyText(link)
          setCopied(true)
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        Copiar
      </Button>
    </div>
  )
}

export function InviteDialog({
  open,
  onOpenChange,
  defaultRole = "client",
  title,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultRole?: Role
  title?: string
}) {
  const { role } = useOrg()
  const roles = invitableRoles(role)
  const invite = useInvite()
  const [result, setResult] = useState<{ email: string; link: string | null } | null>(null)
  const startRole = roles.includes(defaultRole) ? defaultRole : (roles[0] ?? "client")

  const form = useForm({
    defaultValues: { email: "", role: startRole as Role },
    validators: { onSubmit: inviteSchema },
    onSubmit: async ({ value }) => {
      const res = await invite
        .mutateAsync({ email: value.email.trim().toLowerCase(), role: value.role })
        .catch(() => null)
      if (res) setResult({ email: res.invitation.email ?? value.email, link: res.link })
    },
  })

  function close(next: boolean) {
    onOpenChange(next)
    if (!next) {
      setResult(null)
      invite.reset()
      form.reset()
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title ?? (startRole === "client" ? "Invitar cliente" : "Invitar")}</DialogTitle>
          <DialogDescription>
            {result
              ? `Le enviamos la invitación a ${result.email}. Vence en 7 días.`
              : "Le llega un correo con un enlace para unirse."}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="flex flex-col gap-3">
            {result.link ? (
              <>
                <p className="text-muted-foreground text-sm">También puedes mandarle este enlace:</p>
                <CopyLink link={result.link} />
              </>
            ) : null}
            <DialogFooter>
              <Button variant="outline" onClick={() => setResult(null)}>
                Invitar a otra persona
              </Button>
              <Button onClick={() => close(false)}>Listo</Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              form.handleSubmit()
            }}
          >
            <form.Field name="email">
              {(field) => (
                <TextField
                  field={field}
                  label="Correo"
                  type="email"
                  autoComplete="off"
                  placeholder="nombre@correo.com"
                />
              )}
            </form.Field>
            {roles.length > 1 ? (
              <form.Field name="role">
                {(field) => (
                  <FieldShell field={field} label="Rol">
                    <NativeSelect
                      id={field.name}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value as Role)}
                    >
                      {roles.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </NativeSelect>
                  </FieldShell>
                )}
              </form.Field>
            ) : null}
            <FormError message={invite.isError ? errorMessage(invite.error) : null} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={invite.isPending}>
                {invite.isPending ? "Enviando…" : "Enviar invitación"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
