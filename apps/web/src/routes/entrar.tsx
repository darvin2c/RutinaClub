import { useForm } from "@tanstack/react-form"
import { useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { z } from "zod"
import { AuthLayout } from "@/components/auth-layout"
import { FormError, TextField } from "@/components/form"
import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"
import { refreshMe } from "@/lib/session"

export const signInSchema = z.object({
  email: z.email("Escribe un correo válido."),
  password: z.string().min(1, "Escribe tu contraseña."),
})

export const Route = createFileRoute("/entrar")({
  validateSearch: z.object({
    redirect: z.string().optional(),
    aviso: z.enum(["contrasena-nueva", "sesiones", "cuenta-eliminada", "organizacion-eliminada"]).optional(),
  }),
  component: SignInPage,
})

export function authErrorMessage(error: { status?: number; code?: string; message?: string } | null | undefined) {
  if (!error) return null
  if (error.status === 401 || error.code === "INVALID_EMAIL_OR_PASSWORD") return "Correo o contraseña incorrectos."
  if (error.code === "USER_ALREADY_EXISTS" || error.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")
    return "Ya hay una cuenta con ese correo. Entra con tu contraseña."
  if (error.code === "PASSWORD_TOO_SHORT") return "La contraseña debe tener al menos 8 caracteres."
  if (error.status === 0 || !error.status) return "No se pudo conectar con el servidor. Revisa tu conexión."
  return error.message || "No se pudo completar. Intenta de nuevo."
}

export function SignInForm({ onDone, defaultEmail = "" }: { onDone: () => void; defaultEmail?: string }) {
  const [error, setError] = useState<string | null>(null)
  const form = useForm({
    defaultValues: { email: defaultEmail, password: "" },
    validators: { onSubmit: signInSchema },
    onSubmit: async ({ value }) => {
      setError(null)
      const res = await authClient.signIn.email({ email: value.email.trim(), password: value.password })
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
      <form.Field name="email">
        {(field) => <TextField field={field} label="Correo" type="email" autoComplete="email" />}
      </form.Field>
      <form.Field name="password">
        {(field) => <TextField field={field} label="Contraseña" type="password" autoComplete="current-password" />}
      </form.Field>
      <FormError message={error} />
      <form.Subscribe selector={(s) => s.isSubmitting}>
        {(submitting) => (
          <Button type="submit" size="lg" disabled={submitting}>
            {submitting ? "Entrando…" : "Entrar"}
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

const NOTICE = {
  "contrasena-nueva": "Listo, guardamos tu contraseña nueva. Entra con ella.",
  sesiones: "Cerramos tu sesión en todos tus dispositivos.",
  "cuenta-eliminada": "Eliminamos tu cuenta. Gracias por usar easyGym.",
  "organizacion-eliminada": "Eliminamos la organización.",
} as const

function SignInPage() {
  const { redirect, aviso } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <AuthLayout
      title="Entrar"
      subtitle="Panel de tu gym o de tu trabajo como entrenador."
      footer={
        <>
          ¿No tienes cuenta?{" "}
          <Link to="/crear-cuenta" className="font-semibold text-primary">
            Crear cuenta
          </Link>
        </>
      }
    >
      {aviso ? (
        <p aria-live="polite" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
          {NOTICE[aviso]}
        </p>
      ) : null}
      <SignInForm
        onDone={async () => {
          await refreshMe(queryClient).catch(() => null)
          if (redirect?.startsWith("/")) navigate({ href: redirect })
          else navigate({ to: "/" })
        }}
      />
      <Link to="/olvide-contrasena" className="-mt-2 font-semibold text-primary text-sm">
        Olvidé mi contraseña
      </Link>
    </AuthLayout>
  )
}
