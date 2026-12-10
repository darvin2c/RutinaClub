import { useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { CheckCircle2Icon } from "lucide-react"
import { useEffect } from "react"
import { z } from "zod"
import { AuthLayout } from "@/components/auth-layout"
import { FormError } from "@/components/form"
import { buttonVariants } from "@/components/ui/button"
import { meQueryKey } from "@/lib/session"

/** A donde vuelve el enlace de verificación del correo (la API lo atiende y redirige aquí). */
export const Route = createFileRoute("/correo-verificado")({
  validateSearch: z.object({ error: z.string().optional() }),
  component: VerifiedPage,
})

function VerifiedPage() {
  const { error } = Route.useSearch()
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!error) queryClient.invalidateQueries({ queryKey: meQueryKey })
  }, [error, queryClient])
  return (
    <AuthLayout title={error ? "No pudimos confirmar tu correo" : "Correo confirmado"}>
      {error ? (
        <>
          <FormError message="El enlace venció o ya se usó. Entra y pide uno nuevo desde Mi cuenta." />
          <Link to="/cuenta" className={buttonVariants({ size: "lg" })}>
            Ir a Mi cuenta
          </Link>
        </>
      ) : (
        <>
          <p className="flex items-start gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
            <CheckCircle2Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            Listo. Si olvidas tu contraseña, te la podremos enviar a este correo.
          </p>
          <Link to="/" className={buttonVariants({ size: "lg" })}>
            Ir al panel
          </Link>
        </>
      )}
    </AuthLayout>
  )
}
