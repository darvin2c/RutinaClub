import { Link } from "@tanstack/react-router"
import {
  ChartColumnIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  type LucideIcon,
  RepeatIcon,
  SparklesIcon,
  UserPlusIcon,
  UsersRoundIcon,
} from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { InviteDialog } from "@/components/invite-dialog"
import { pendingProfessionals } from "@/components/onboarding/team-invites"
import { Button, buttonVariants } from "@/components/ui/button"
import type { BillingSummary, Invitation, Org, TeamMember } from "@/lib/api-types"
import { DEFAULT_BRAND_COLOR } from "@/lib/brand"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

/**
 * Una organización recién creada: nadie de su equipo tiene clientes y nadie usó la app nunca. En vez de ceros y
 * gráficos vacíos, Reportes muestra los primeros pasos. No depende del período: un mes sin datos de un gym con
 * historia sigue siendo Reportes.
 */
export function isFreshOrg(team: TeamMember[], billing: BillingSummary): boolean {
  if (team.some((m) => m.clientsCount > 0)) return false
  if (billing.billable > 0 || billing.activeToday > 0) return false
  return billing.history.every((h) => h.billable === 0)
}

/** La marca dejó de ser la de fábrica: otro color o un logo. */
export const brandReady = (org: Org) => org.brand.color !== DEFAULT_BRAND_COLOR || !!org.brand.logoUrl

const PROS = ["trainer", "nutritionist"]

export type Step = { key: string; title: string; text: ReactNode; done: boolean; action?: ReactNode }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

/** Qué falta y qué ya está, con lo que de verdad pasó en la organización. */
export function firstSteps(org: Org, team: TeamMember[], invitations: Invitation[]): Omit<Step, "action">[] {
  const joined = team.filter((m) => PROS.includes(m.role))
  const pending = pendingProfessionals(invitations)
  const invited = joined.length + pending.length
  const brand = brandReady(org)
  return [
    { key: "crear", title: `Creaste ${org.name}`, text: "Tu gym ya está en Rutina Club.", done: true },
    {
      key: "marca",
      title: "Ponle tu marca",
      text: brand
        ? org.brand.logoUrl
          ? "Tus clientes ven la app con tu logo y tu color."
          : "Tus clientes ven la app con tu color. Falta tu logo, si quieres."
        : "Tu color y tu logo en la app de tus clientes.",
      done: brand,
    },
    {
      key: "invitar",
      title: "Invita a tus profesionales",
      text:
        invited > 0
          ? `Invitaste a ${plural(invited, "profesional", "profesionales")}.`
          : "Tus entrenadores y nutricionistas reciben un correo para unirse.",
      done: invited > 0,
    },
    {
      key: "unirse",
      title: "Tus profesionales se unen",
      text:
        joined.length > 0
          ? `${joined.map((m) => firstName(m.person.name)).join(", ")} ya ${joined.length === 1 ? "está" : "están"} en tu equipo.${pending.length > 0 ? ` Falta${pending.length === 1 ? "" : "n"} ${pending.length}.` : ""}`
          : pending.length > 0
            ? `Esperando que ${pending.length === 1 ? "acepte" : "acepten"}: ${pending.map((i) => i.email).join(", ")}.`
            : "Cuando acepten la invitación, aparecen en Equipo.",
      done: joined.length > 0,
    },
    {
      key: "clientes",
      title: "Suman a sus clientes desde la app",
      text: "Tus profesionales invitan a sus clientes y les arman rutinas y dietas en la app Rutina Club.",
      done: false,
    },
  ]
}

export function FirstSteps({ team, invitations }: { team: TeamMember[]; invitations: Invitation[] }) {
  const uid = useId()
  const { org } = useOrg()
  const [inviting, setInviting] = useState(false)
  const steps: Step[] = firstSteps(org, team, invitations).map((s) => ({
    ...s,
    action:
      s.key === "marca" ? (
        <Link to="/marca" className={buttonVariants({ variant: s.done ? "outline" : "default", size: "sm" })}>
          {s.done ? "Cambiar mi marca" : "Elegir mi marca"}
        </Link>
      ) : s.key === "invitar" ? (
        <Button variant={s.done ? "outline" : "default"} size="sm" onClick={() => setInviting(true)}>
          <UserPlusIcon />
          {s.done ? "Invitar a otra persona" : "Invitar profesional"}
        </Button>
      ) : s.key === "unirse" && !s.done && team.length + invitations.length > 0 ? (
        <Link to="/equipo" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2.5 text-primary")}>
          Ver Equipo
          <ChevronRightIcon data-icon="inline-end" />
        </Link>
      ) : undefined,
  }))
  const done = steps.filter((s) => s.done).length
  const next = steps.findIndex((s) => !s.done)

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section
        aria-labelledby={`${uid}-pasos`}
        className="flex min-w-0 flex-[3_1_460px] flex-col gap-5 rounded-xl border bg-card p-5 sm:p-6"
      >
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id={`${uid}-pasos`} className="font-bold font-marca text-xl tracking-tight">
              Primeros pasos
            </h2>
            <span className="font-semibold text-muted-foreground text-sm tabular-nums">
              {done} de {steps.length} listos
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Primeros pasos listos"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={done}
            className="flex gap-1.5"
          >
            {steps.map((s) => (
              <span
                key={s.key}
                className={cn("h-1.5 flex-1 rounded-full", s.done ? "bg-primary-fill" : "bg-secondary")}
              />
            ))}
          </div>
        </header>
        <ol className="flex flex-col">
          {steps.map((s, i) => (
            <li key={s.key} data-done={s.done || undefined} className="relative flex gap-4 pb-5 last:pb-0">
              {i < steps.length - 1 ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-9 bottom-1 left-[15px] w-0.5 rounded-full",
                    s.done ? "bg-primary-fill/40" : "bg-border",
                  )}
                />
              ) : null}
              <span
                aria-hidden
                className={cn(
                  "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full font-bold text-sm tabular-nums",
                  s.done && "bg-primary-fill text-primary-fill-foreground",
                  !s.done && i === next && "border-2 border-primary bg-card text-primary",
                  !s.done && i !== next && "border border-input bg-card text-muted-foreground",
                )}
              >
                {s.done ? <CheckIcon className="size-4" strokeWidth={3} /> : i + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
                <h3 className={cn("font-bold text-[15px]", s.done && "text-muted-foreground")}>
                  <span className="sr-only">{s.done ? "Listo:" : "Pendiente:"}</span> {s.title}
                </h3>
                <p className="text-muted-foreground text-sm leading-relaxed [overflow-wrap:anywhere]">{s.text}</p>
                {s.action && (i === next || s.done) ? (
                  <div className="mt-2 flex flex-wrap gap-2">{s.action}</div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
      <WhatYouWillSee className="flex-[2_1_320px]" />
      <InviteDialog open={inviting} onOpenChange={setInviting} defaultRole="trainer" title="Invitar profesional" />
    </div>
  )
}

const PREVIEW: { icon: LucideIcon; label: string; text: string }[] = [
  { icon: UsersRoundIcon, label: "Usuarios activos", text: "Quiénes usaron la app en el período." },
  {
    icon: ChartColumnIcon,
    label: "Cumplimiento",
    text: "Qué parte de las sesiones y de los días de dieta se cumplió.",
  },
  { icon: RepeatIcon, label: "Retención", text: "Quiénes siguen usando la app del período anterior." },
  { icon: SparklesIcon, label: "Propuestas de la IA", text: "Cuántas revisó tu equipo y qué hizo con ellas." },
  { icon: ClockIcon, label: "Tiempo hasta aprobar", text: "Cuánto tarda tu equipo en responder." },
]

const GHOST_BARS = [38, 52, 46, 61, 57, 70, 66, 78]

/** Lo que traerá Reportes, sin números inventados: las cifras y un gráfico fantasma. */
function WhatYouWillSee({ className }: { className?: string }) {
  const uid = useId()
  return (
    <section
      aria-labelledby={`${uid}-veras`}
      className={cn("flex min-w-0 flex-col gap-5 rounded-xl border bg-card p-5 sm:p-6", className)}
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${uid}-veras`} className="font-bold text-[15px]">
          Lo que verás aquí
        </h2>
        <p className="text-muted-foreground text-sm leading-relaxed">
          Los reportes aparecen cuando tus clientes empiecen a entrenar con la app.
        </p>
      </div>
      <div aria-hidden className="flex h-28 items-end gap-1.5 rounded-lg border border-dashed px-3 pt-3">
        {GHOST_BARS.map((h, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: barras de adorno, siempre las mismas
            key={i}
            className={cn(
              "flex-1 rounded-t-md",
              i === GHOST_BARS.length - 1 ? "bg-primary-fill/35" : "bg-muted-foreground/12",
            )}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        {PREVIEW.map(({ icon: Icon, label, text }) => (
          <li key={label} className="flex gap-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold text-sm">{label}</span>
              <span className="text-muted-foreground text-xs leading-relaxed">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
