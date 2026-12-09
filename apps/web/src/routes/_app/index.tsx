import { createFileRoute, Link } from "@tanstack/react-router"
import { PartyPopperIcon, UserPlusIcon } from "lucide-react"
import { type ReactNode, useState } from "react"
import { InviteDialog } from "@/components/invite-dialog"
import { EmptyState, ErrorState, LoadingRows, PageHeader, PageShell, Panel } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button, buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import type { AttentionKind, Dashboard, UsageMonth } from "@/lib/api-types"
import { currentMonthName, formatLongToday, monthName, prevMonthName, shortName } from "@/lib/format"
import { canSeeBilling, invitableRoles } from "@/lib/permissions"
import { useDashboard, useUsage } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/")({ component: HomePage })

const ATTENTION_ACTION: Record<AttentionKind, { label: string; tab: "mensajes" | "resumen" | "checkins" }> = {
  no_workout: { label: "Escribir", tab: "mensajes" },
  no_food_log: { label: "Escribir", tab: "mensajes" },
  membership_expiring: { label: "Renovar", tab: "resumen" },
  checkin_pending: { label: "Revisar", tab: "checkins" },
}

function Kpi({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border bg-card p-4">
      <span className="font-semibold text-[13px] text-muted-foreground">{label}</span>
      <span className="font-extrabold text-3xl tabular-nums tracking-tight">{value}</span>
      {children}
    </div>
  )
}

export function diffText(now: number, prev: number): string {
  const d = now - prev
  if (now === 0 && prev === 0) return "Invita a tu primer cliente"
  if (d === 0) return `Igual que en ${prevMonthName()}`
  return `${Math.abs(d)} ${d > 0 ? "más" : "menos"} que en ${prevMonthName()}`
}

function Kpis({ data }: { data: Dashboard }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-3">
      <Kpi label={`Clientes activos en ${currentMonthName()}`} value={data.activeClientsThisMonth}>
        <span className="text-muted-foreground text-xs">
          {diffText(data.activeClientsThisMonth, data.activeClientsPrevMonth)}
        </span>
      </Kpi>
      <Kpi label="Check-ins por revisar" value={data.pendingCheckins}>
        <span className="text-muted-foreground text-xs">
          {data.checkinsToday === 0
            ? "Ninguno llegó hoy"
            : data.checkinsToday === 1
              ? "1 llegó hoy"
              : `${data.checkinsToday} llegaron hoy`}
        </span>
      </Kpi>
      <Kpi
        label="Cumplimiento de rutinas"
        value={data.workoutCompliance === null ? "—" : `${Math.round(data.workoutCompliance)}%`}
      >
        {data.workoutCompliance !== null ? <Bar value={data.workoutCompliance} /> : <NoData />}
      </Kpi>
      <Kpi
        label="Cumplimiento de dietas"
        value={data.dietCompliance === null ? "—" : `${Math.round(data.dietCompliance)}%`}
      >
        {data.dietCompliance !== null ? <Bar value={data.dietCompliance} /> : <NoData />}
      </Kpi>
    </div>
  )
}

const Bar = ({ value }: { value: number }) => (
  <span className="h-1.5 rounded-full bg-secondary">
    <span className="block h-1.5 rounded-full bg-series-1" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
  </span>
)
const NoData = () => <span className="text-muted-foreground text-xs">Aún sin datos esta semana</span>

function Attention({ data }: { data: Dashboard }) {
  const items = data.attention
  const people = new Set(items.map((a) => a.client.id)).size
  return (
    <Panel
      title="Necesitan atención"
      action={
        people > 0 ? (
          <span className="text-[13px] text-muted-foreground">{people === 1 ? "1 persona" : `${people} personas`}</span>
        ) : null
      }
      className="flex-[2_1_440px] gap-0"
    >
      {items.length === 0 ? (
        <EmptyState
          icon={PartyPopperIcon}
          title="Todo en orden"
          description="Nadie necesita atención por ahora."
          className="mt-2 border-0"
        />
      ) : (
        <ul className="mt-2">
          {items.map((a) => {
            const action = ATTENTION_ACTION[a.kind]
            return (
              <li key={`${a.client.id}-${a.kind}`} className="flex items-center gap-3 border-t py-2.5">
                <PersonAvatar name={a.client.name} image={a.client.image} className="size-9" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Link
                    to="/clientes/$clientId"
                    params={{ clientId: a.client.id }}
                    className="truncate font-bold text-sm hover:underline"
                  >
                    {a.client.name}
                  </Link>
                  <span className="text-[13px] text-muted-foreground">
                    {a.detail}
                    {a.staffName ? ` · ${shortName(a.staffName)}` : ""}
                  </span>
                </div>
                <Link
                  to="/clientes/$clientId"
                  params={{ clientId: a.client.id }}
                  search={{ tab: action.tab }}
                  className={buttonVariants({ variant: "outline", size: "sm", className: "text-primary" })}
                >
                  {action.label}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function UsageChart({ months }: { months: UsageMonth[] }) {
  const max = Math.max(1, ...months.map((m) => m.activeClients))
  return (
    <div className="flex h-28 items-end gap-2" role="img" aria-label="Clientes activos por mes">
      {months.map((m) => (
        <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
          <span className="font-semibold text-[11px] tabular-nums">{m.activeClients}</span>
          <span
            className="w-full rounded-t-md bg-series-1"
            style={{ height: `${Math.max(4, (m.activeClients / max) * 72)}px` }}
          />
          <span className="text-[11px] text-muted-foreground">
            {capitalize(monthName(m.month, "short").replace(".", ""))}
          </span>
        </div>
      ))}
    </div>
  )
}

function PlanUsage({ data }: { data: Dashboard }) {
  const usage = useUsage(true)
  return (
    <Panel title="Plan y uso" className="flex-[1_1_280px]">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">Clientes activos este mes</span>
        <span className="font-bold tabular-nums">{data.activeClientsThisMonth}</span>
      </div>
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">Precio por cliente</span>
        <span className="font-bold">Precio según tu plan</span>
      </div>
      {usage.isPending ? (
        <Skeleton className="h-28" />
      ) : usage.isError ? (
        <ErrorState error={usage.error} onRetry={() => usage.refetch()} />
      ) : usage.data.length > 0 ? (
        <UsageChart months={usage.data} />
      ) : null}
      <p className="text-muted-foreground text-xs">Cuenta como activo quien estuvo activo al menos un día del mes.</p>
    </Panel>
  )
}

function TeamPanel({ data }: { data: Dashboard }) {
  return (
    <Panel
      title="Equipo"
      className="flex-[1_1_280px]"
      action={
        <Link to="/equipo" className="font-semibold text-primary text-sm">
          Ver equipo
        </Link>
      }
    >
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">Entrenadores</span>
        <span className="font-bold tabular-nums">{data.team.trainers}</span>
      </div>
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">Nutricionistas</span>
        <span className="font-bold tabular-nums">{data.team.nutritionists}</span>
      </div>
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">Invitaciones pendientes</span>
        <span className="font-bold tabular-nums">{data.team.pendingInvitations}</span>
      </div>
    </Panel>
  )
}

function HomePage() {
  const { org, role } = useOrg()
  const dashboard = useDashboard()
  const [inviting, setInviting] = useState(false)
  const canInvite = invitableRoles(role).length > 0
  const manager = canSeeBilling(role)

  return (
    <PageShell>
      <PageHeader
        title="Inicio"
        subtitle={`${formatLongToday(org.timezone)} · ${org.name}`}
        actions={
          canInvite ? (
            <Button onClick={() => setInviting(true)}>
              <UserPlusIcon />
              <span className="max-sm:sr-only">{manager ? "Invitar" : "Invitar cliente"}</span>
            </Button>
          ) : null
        }
      />
      {dashboard.isPending ? (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[106px]" />
            ))}
          </div>
          <LoadingRows rows={4} />
        </>
      ) : dashboard.isError ? (
        <ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} />
      ) : (
        <>
          <Kpis data={dashboard.data} />
          <div className="flex flex-wrap items-start gap-3">
            <Attention data={dashboard.data} />
            {manager ? (
              <div className="flex flex-[1_1_280px] flex-col gap-3">
                <PlanUsage data={dashboard.data} />
                <TeamPanel data={dashboard.data} />
              </div>
            ) : null}
          </div>
        </>
      )}
      {canInvite ? <InviteDialog open={inviting} onOpenChange={setInviting} /> : null}
    </PageShell>
  )
}
