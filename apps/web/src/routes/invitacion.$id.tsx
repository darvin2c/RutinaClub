import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { CheckCircle2Icon } from "lucide-react"
import { useLayoutEffect, useState } from "react"
import { AuthLayout } from "@/components/auth-layout"
import { FormError } from "@/components/form"
import { LoadingRows } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button } from "@/components/ui/button"
import { ApiError, api, errorMessage, fileUrl } from "@/lib/api"
import type { Org, PublicInvitation, Role } from "@/lib/api-types"
import { authClient } from "@/lib/auth-client"
import { applyBrandColor } from "@/lib/brand"
import { initials, ORG_KIND_LABEL, ROLE_LABEL } from "@/lib/format"
import { refreshMe, storeOrg, useMe } from "@/lib/session"
import { cn } from "@/lib/utils"
import { SignUpForm } from "./crear-cuenta"
import { SignInForm } from "./entrar"

export const Route = createFileRoute("/invitacion/$id")({ component: InvitationPage })

const STATUS_TEXT: Record<Exclude<PublicInvitation["status"], "pending">, string> = {
  accepted: "Esta invitación ya fue aceptada.",
  expired: "Esta invitación venció. Pide una nueva a quien te invitó.",
  canceled: "Esta invitación fue cancelada.",
}

function OrgBrand({ invitation }: { invitation: PublicInvitation }) {
  const logo = fileUrl(invitation.org.brand.logoUrl)
  const inviter = invitation.invitedBy
  return (
    <div className="flex flex-col items-center gap-3 text-center lg:gap-4">
      {logo ? (
        <img
          src={logo}
          alt={`Logo de ${invitation.org.name}`}
          className="size-20 rounded-3xl bg-white object-contain p-1.5 shadow-sm lg:size-28"
        />
      ) : (
        <span
          aria-hidden
          className="flex size-20 items-center justify-center rounded-full border-4 border-current font-extrabold font-marca text-3xl tracking-[-0.02em] lg:size-28 lg:text-[2.6rem]"
        >
          {initials(invitation.org.name)}
        </span>
      )}
      <div className="flex flex-col gap-0.5">
        <span className="text-balance font-extrabold font-marca text-[2.4375rem] leading-[1.05] tracking-[-0.035em] lg:text-[3.0625rem]">
          {invitation.org.name}
        </span>
        <span className="text-sm opacity-90">{ORG_KIND_LABEL[invitation.org.kind]}</span>
      </div>
      {inviter?.name ? (
        <span className="mt-1 flex items-center gap-2 rounded-full bg-black/10 py-1 pr-3.5 pl-1 font-semibold text-sm dark:bg-black/20">
          <PersonAvatar name={inviter.name} image={inviter.image} className="size-7 bg-white/80 text-[#1D2026]" />
          Te invita {inviter.name}
        </span>
      ) : null}
    </div>
  )
}

function InvitationPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const me = useMe()
  const [mode, setMode] = useState<"signup" | "signin">("signup")
  const [accepted, setAccepted] = useState<{ org: Org; role: Role } | null>(null)

  const invitation = useQuery({
    queryKey: ["public-invitation", id],
    queryFn: () => api<PublicInvitation>(`/api/public/invitations/${id}`, { org: false }),
  })

  useLayoutEffect(() => {
    applyBrandColor(invitation.data?.org.brand.color)
  }, [invitation.data?.org.brand.color])

  const accept = useMutation({
    mutationFn: () => api<{ org: Org; role: Role }>(`/api/invitations/${id}/accept`, { method: "POST", org: false }),
    onSuccess: async (res) => {
      await refreshMe(queryClient).catch(() => null)
      if (res.role === "client") {
        setAccepted(res)
        return
      }
      storeOrg(res.org.id)
      navigate({ to: "/" })
    },
  })

  async function afterAuth() {
    await refreshMe(queryClient).catch(() => null)
    accept.mutate()
  }

  if (invitation.isPending || me.isPending) {
    return (
      <AuthLayout title="Invitación">
        <LoadingRows rows={3} />
      </AuthLayout>
    )
  }
  if (invitation.isError) {
    const notFound = invitation.error instanceof ApiError && invitation.error.status === 404
    return (
      <AuthLayout
        title={notFound ? "No encontramos esta invitación" : "No pudimos abrir la invitación"}
        subtitle={
          notFound
            ? "Revisa que el enlace esté completo o pide a quien te invitó que te mande uno nuevo."
            : errorMessage(invitation.error)
        }
        footer={
          <Link to="/entrar" className="font-semibold text-primary">
            Ir a entrar
          </Link>
        }
      >
        {notFound ? null : (
          <Button variant="outline" onClick={() => invitation.refetch()}>
            Reintentar
          </Button>
        )}
      </AuthLayout>
    )
  }

  const inv = invitation.data
  const brand = <OrgBrand invitation={inv} />
  const subtitle = (
    <>
      Te invitan como <strong className="text-foreground">{ROLE_LABEL[inv.role].toLowerCase()}</strong> con el correo{" "}
      <strong className="text-foreground">{inv.email}</strong>.
    </>
  )

  if (accepted) {
    return (
      <AuthLayout title="¡Listo!" brand={brand}>
        <p className="flex items-start gap-2 text-sm">
          <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          Ya eres parte de {accepted.org.name}. Descarga la app de Rutina Club y entra con tu correo para ver tu rutina
          y tu dieta.
        </p>
      </AuthLayout>
    )
  }

  if (inv.status !== "pending") {
    return (
      <AuthLayout title="Invitación" brand={brand}>
        <FormError message={STATUS_TEXT[inv.status]} />
      </AuthLayout>
    )
  }

  const user = me.data?.user
  if (user) {
    const sameEmail = user.email.toLowerCase() === (inv.email ?? "").toLowerCase()
    return (
      <AuthLayout title="Aceptar invitación" subtitle={subtitle} brand={brand}>
        {sameEmail ? (
          <>
            <FormError message={accept.isError ? errorMessage(accept.error) : null} />
            <Button size="lg" onClick={() => accept.mutate()} disabled={accept.isPending}>
              {accept.isPending ? "Aceptando…" : "Aceptar invitación"}
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm">
              Entraste como <strong>{user.email}</strong>. Para aceptar, sal y entra con <strong>{inv.email}</strong>.
            </p>
            <Button
              variant="outline"
              onClick={async () => {
                await authClient.signOut().catch(() => undefined)
                await refreshMe(queryClient).catch(() => null)
              }}
            >
              Salir de esta cuenta
            </Button>
          </>
        )}
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Aceptar invitación" subtitle={subtitle} brand={brand}>
      <div role="tablist" aria-label="Cuenta" className="grid grid-cols-2 gap-0.5 rounded-xl bg-secondary p-0.5">
        {(
          [
            ["signup", "Soy nuevo"],
            ["signin", "Ya tengo cuenta"],
          ] as const
        ).map(([key, text]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            onClick={() => setMode(key)}
            className={cn(
              "h-8 rounded-[10px] font-semibold text-[13px]",
              mode === key ? "bg-background shadow-xs" : "text-muted-foreground",
            )}
          >
            {text}
          </button>
        ))}
      </div>
      {mode === "signup" ? (
        <SignUpForm
          defaultEmail={inv.email ?? undefined}
          lockEmail
          submitLabel="Crear cuenta y aceptar"
          onDone={afterAuth}
        />
      ) : (
        <SignInForm defaultEmail={inv.email ?? undefined} onDone={afterAuth} />
      )}
      <FormError message={accept.isError ? errorMessage(accept.error) : null} />
    </AuthLayout>
  )
}
