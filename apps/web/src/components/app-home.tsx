import { Link, useNavigate } from "@tanstack/react-router"
import { ArrowRightLeftIcon, SmartphoneIcon, UserRoundIcon } from "lucide-react"
import { AccountUsersCard } from "@/components/account-users"
import { PageHeader, PageShell } from "@/components/page"
import { Button, buttonVariants } from "@/components/ui/button"
import { ORG_KIND_LABEL, ROLE_LABEL } from "@/lib/format"
import { canSeeBilling } from "@/lib/permissions"
import { useOrg } from "@/lib/session"

/**
 * Inicio de quien no ve Reportes (entrenadores, nutricionistas y el dueño de un espacio de profesional): su
 * trabajo con clientes está en la app. Aquí tiene Mi cuenta, el cambio de organización y, si administra un espacio
 * de profesional, sus usuarios del mes.
 */
export function AppHome() {
  const { me, org, role, memberships, switchOrg } = useOrg()
  const navigate = useNavigate()
  const others = memberships.filter((m) => m.org.id !== org.id)
  const firstName = me.user.name.trim().split(/\s+/)[0] ?? ""
  const billing = canSeeBilling(role, org.kind)

  return (
    <PageShell>
      <PageHeader title={`Hola, ${firstName}`} subtitle={`${org.name} · ${ROLE_LABEL[role]}`} />
      <div className="flex flex-wrap items-start gap-4">
        <section className="flex min-w-0 flex-[3_1_420px] flex-col gap-4 rounded-xl border bg-card p-6">
          <span className="flex size-11 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
            <SmartphoneIcon className="size-5" aria-hidden />
          </span>
          <div className="flex flex-col gap-2">
            <h2 className="font-bold text-xl tracking-tight">Tu trabajo con clientes está en la app Rutina Club</h2>
            <p className="max-w-prose text-muted-foreground text-sm leading-relaxed">
              Rutinas, dietas, mensajes, check-ins y las propuestas de la IA se revisan y se aprueban desde la app.{" "}
              {billing
                ? "Aquí administras tu espacio: la marca, los ajustes y los usuarios de tu cuenta."
                : "Este panel lo usan el dueño y los administradores del gimnasio."}
            </p>
          </div>
          <ol className="flex flex-col gap-2 text-sm">
            <li className="flex gap-2">
              <Step n={1} />
              <span>Descarga Rutina Club en Google Play o en la App Store.</span>
            </li>
            <li className="flex gap-2">
              <Step n={2} />
              <span>
                Entra con tu correo <span className="font-semibold">{me.user.email}</span> y la misma contraseña.
              </span>
            </li>
            <li className="flex gap-2">
              <Step n={3} />
              <span>
                {billing
                  ? `Elige ${org.name}: desde ahí invitas a tus clientes y apruebas lo que te propone la IA.`
                  : `Elige ${org.name} y empieza por lo que está por aprobar.`}
              </span>
            </li>
          </ol>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link to="/cuenta" className={buttonVariants({ variant: "outline" })}>
              <UserRoundIcon />
              Mi cuenta
            </Link>
          </div>
        </section>

        <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-4">
          {billing ? <AccountUsersCard /> : null}
          {others.length > 0 ? (
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <h2 className="font-bold text-[15px]">Tus otras organizaciones</h2>
              <ul className="flex flex-col">
                {others.map((m) => (
                  <li key={m.org.id} className="flex items-center gap-3 border-t py-2.5 first:border-t-0">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-semibold text-sm">{m.org.name}</span>
                      <span className="text-muted-foreground text-xs">
                        {ORG_KIND_LABEL[m.org.kind]} · {ROLE_LABEL[m.role]}
                      </span>
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        switchOrg(m.org.id)
                        navigate({ to: "/" })
                      }}
                    >
                      <ArrowRightLeftIcon />
                      Cambiar
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </PageShell>
  )
}

function Step({ n }: { n: number }) {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary font-bold text-[11px] text-muted-foreground">
      {n}
    </span>
  )
}
