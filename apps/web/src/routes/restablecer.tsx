import { useForm } from "@tanstack/react-form"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { z } from "zod"
import { AuthLayout } from "@/components/auth-layout"
import { FormError, TextField } from "@/components/form"
import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"

export const Route = createFileRoute("/restablecer")({
  validateSearch: z.object({ token: z.string().optional() }),
  component: ResetPage,
})

function ResetPage() {
  const { token } = Route.useSearch()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const form = useForm({
    defaultValues: { password: "" },
    validators: { onSubmit: z.object({ password: z.string().min(8, "Usa al menos 8 caracteres.") }) },
    onSubmit: async ({ value }) => {
      setError(null)
      const res = await authClient.resetPassword({ newPassword: value.password, token: token ?? "" })
      if (res.error) {
        setError("El enlace ya no sirve. Pide uno nuevo.")
        return
      }
      navigate({ to: "/entrar" })
    },
  })
  return (
    <AuthLayout
      title="Nueva contraseña"
      footer={
        <Link to="/olvide-contrasena" className="font-semibold text-primary">
          Pedir otro enlace
        </Link>
      }
    >
      {!token ? (
        <FormError message="Falta el enlace del correo. Pide uno nuevo." />
      ) : (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <form.Field name="password">
            {(field) => (
              <TextField field={field} label="Contraseña nueva" type="password" autoComplete="new-password" />
            )}
          </form.Field>
          <FormError message={error} />
          <Button type="submit" size="lg">
            Guardar contraseña
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
