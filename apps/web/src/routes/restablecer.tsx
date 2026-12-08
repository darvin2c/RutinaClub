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
    defaultValues: { password: "", repeat: "" },
    validators: {
      onSubmit: z
        .object({
          password: z.string().min(8, "Usa al menos 8 caracteres.").max(128, "Máximo 128 caracteres."),
          repeat: z.string(),
        })
        .refine((v) => v.password === v.repeat, { path: ["repeat"], message: "No coincide con la contraseña nueva." }),
    },
    onSubmit: async ({ value }) => {
      setError(null)
      const res = await authClient.resetPassword({ newPassword: value.password, token: token ?? "" })
      if (res.error) {
        setError(
          res.error.code === "INVALID_TOKEN" || res.error.status === 400
            ? "El enlace venció o ya se usó. Pide uno nuevo."
            : !res.error.status
              ? "No se pudo conectar con el servidor. Revisa tu conexión."
              : (res.error.message ?? "No se pudo guardar. Intenta de nuevo."),
        )
        return
      }
      navigate({ to: "/entrar", search: { aviso: "contrasena-nueva" } })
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
          <form.Field name="repeat">
            {(field) => (
              <TextField field={field} label="Repite la contraseña" type="password" autoComplete="new-password" />
            )}
          </form.Field>
          <FormError message={error} />
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(submitting) => (
              <Button type="submit" size="lg" disabled={submitting}>
                {submitting ? "Guardando…" : "Guardar contraseña"}
              </Button>
            )}
          </form.Subscribe>
        </form>
      )}
    </AuthLayout>
  )
}
