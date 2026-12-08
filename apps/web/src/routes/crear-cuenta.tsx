import { useForm } from "@tanstack/react-form"
import { useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { z } from "zod"
import { AuthLayout } from "@/components/auth-layout"
import { FormError, TextField } from "@/components/form"
import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"
import { meQueryKey } from "@/lib/session"
import { authErrorMessage } from "./entrar"

export const signUpSchema = z.object({
  name: z.string().trim().min(2, "Escribe tu nombre."),
  email: z.email("Escribe un correo válido."),
  password: z.string().min(8, "Usa al menos 8 caracteres."),
})

export const Route = createFileRoute("/crear-cuenta")({ component: SignUpPage })

export function SignUpForm({
  onDone,
  defaultEmail = "",
  lockEmail = false,
  submitLabel = "Crear cuenta",
}: {
  onDone: () => void
  defaultEmail?: string
  lockEmail?: boolean
  submitLabel?: string
}) {
  const [error, setError] = useState<string | null>(null)
  const form = useForm({
    defaultValues: { name: "", email: defaultEmail, password: "" },
    validators: { onSubmit: signUpSchema },
    onSubmit: async ({ value }) => {
      setError(null)
      const res = await authClient.signUp.email({
        name: value.name.trim(),
        email: value.email.trim(),
        password: value.password,
      })
      if (res.error) {
        setError(authErrorMessage(res.error))
        return
      }
      onDone()
    },
  })
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
    >
      <form.Field name="name">
        {(field) => <TextField field={field} label="Nombre y apellido" autoComplete="name" />}
      </form.Field>
      <form.Field name="email">
        {(field) => (
          <TextField field={field} label="Correo" type="email" autoComplete="email" readOnly={lockEmail} />
        )}
      </form.Field>
      <form.Field name="password">
        {(field) => (
          <TextField
            field={field}
            label="Contraseña"
            type="password"
            autoComplete="new-password"
            hint="Al menos 8 caracteres."
          />
        )}
      </form.Field>
      <FormError message={error} />
      <form.Subscribe selector={(s) => s.isSubmitting}>
        {(submitting) => (
          <Button type="submit" size="lg" disabled={submitting}>
            {submitting ? "Creando…" : submitLabel}
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

function SignUpPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <AuthLayout
      title="Crear cuenta"
      subtitle="Luego creas tu gym o tu espacio de entrenador."
      footer={
        <>
          ¿Ya tienes cuenta?{" "}
          <Link to="/entrar" className="font-semibold text-primary">
            Entrar
          </Link>
        </>
      }
    >
      <SignUpForm
        onDone={async () => {
          await queryClient.invalidateQueries({ queryKey: meQueryKey })
          navigate({ to: "/crear-organizacion" })
        }}
      />
    </AuthLayout>
  )
}
