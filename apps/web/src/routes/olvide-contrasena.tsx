import { useForm } from "@tanstack/react-form"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useState } from "react"
import { z } from "zod"
import { AuthLayout } from "@/components/auth-layout"
import { FormError, TextField } from "@/components/form"
import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"

export const Route = createFileRoute("/olvide-contrasena")({ component: ForgotPage })

function ForgotPage() {
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const form = useForm({
    defaultValues: { email: "" },
    validators: { onSubmit: z.object({ email: z.email("Escribe un correo válido.") }) },
    onSubmit: async ({ value }) => {
      setError(null)
      const res = await authClient.requestPasswordReset({
        email: value.email.trim(),
        redirectTo: `${window.location.origin}/restablecer`,
      })
      if (res.error) {
        setError(
          res.error.status === 429
            ? "Demasiados intentos. Espera un momento y vuelve a intentar."
            : !res.error.status
              ? "No se pudo conectar con el servidor. Revisa tu conexión."
              : (res.error.message ?? "No se pudo enviar. Intenta de nuevo."),
        )
        return
      }
      setSent(true)
    },
  })
  return (
    <AuthLayout
      title="Olvidé mi contraseña"
      subtitle="Te enviamos un enlace para crear una nueva."
      footer={
        <Link to="/entrar" className="font-semibold text-primary">
          Volver a entrar
        </Link>
      }
    >
      {sent ? (
        <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
          Si el correo tiene cuenta, te llegará el enlace en unos minutos.
        </p>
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
            {(field) => <TextField field={field} label="Correo" type="email" autoComplete="email" />}
          </form.Field>
          <FormError message={error} />
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(submitting) => (
              <Button type="submit" size="lg" disabled={submitting}>
                {submitting ? "Enviando…" : "Enviar enlace"}
              </Button>
            )}
          </form.Subscribe>
        </form>
      )}
    </AuthLayout>
  )
}
