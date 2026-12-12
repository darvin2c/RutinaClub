import { UsersRoundIcon } from "lucide-react"
import { useState } from "react"
import { EmptyState, ErrorState, LoadingRows, Panel, Pill } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import type { BillingSummary, BillingUser } from "@/lib/api-types"
import { useBillingSummary, useBillingUsers } from "@/lib/queries"
import { longDay, monthLong } from "@/lib/report-format"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

/** Una cifra secundaria del panel: el número arriba, qué es abajo. */
function Stat({ label, value, muted }: { label: string; value: number; muted?: boolean }) {
  return (
    <div className="flex flex-col-reverse gap-1 rounded-lg bg-muted/70 px-3 py-2.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className={cn("font-bold font-marca text-2xl tabular-nums leading-none", muted && "text-muted-foreground")}>
        {value}
      </dd>
    </div>
  )
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

/** Cómo se reparten los que usaron la app (sin repetir: `breakdown` suma `billable`). */
export function breakdownText(b: BillingSummary["breakdown"]): string {
  return [
    plural(b.activeAndUsed, "activo y con uso", "activos y con uso"),
    plural(b.pausedAfterUse, "pausado después de usar", "pausados después de usar"),
    `${b.catalog} del catálogo`,
  ].join(" · ")
}

/**
 * «Usuarios de tu cuenta» (§10.2): solo conteo, sin montos. Lo ven el dueño y los administradores de un gimnasio o
 * de un espacio de profesional; quien lo monta ya lo comprobó (`canSeeBilling`).
 */
/** Nadie usó la app nunca ni hay invitados: una cuenta recién creada. */
export const noUsersYet = (d: BillingSummary) =>
  d.billable === 0 && d.activeToday === 0 && d.pendingInvitations === 0 && d.history.every((h) => h.billable === 0)

export function AccountUsersCard({ className }: { className?: string }) {
  const summary = useBillingSummary()
  const { org } = useOrg()
  const [open, setOpen] = useState(false)
  return (
    <Panel title="Usuarios de tu cuenta" className={cn("gap-1", className)}>
      {summary.isPending ? (
        <div className="flex flex-col gap-2 pt-2" aria-busy="true">
          <span className="sr-only">Cargando…</span>
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
        </div>
      ) : summary.isError ? (
        <ErrorState error={summary.error} onRetry={() => summary.refetch()} />
      ) : noUsersYet(summary.data) ? (
        // Una cuenta nueva: en vez de ceros, qué se va a contar aquí.
        <div className="flex flex-col items-start gap-2 pt-2" data-testid="billable">
          <span className="mb-1 flex size-10 items-center justify-center rounded-lg bg-muted">
            <UsersRoundIcon className="size-5 text-muted-foreground" aria-hidden />
          </span>
          <p className="font-semibold text-sm">Todavía nadie usa la app</p>
          <p className="text-muted-foreground text-sm leading-relaxed">
            Cada mes cuentas aquí a quienes abran la app al menos un día:{" "}
            {org.kind === "gym" ? "los clientes de tus profesionales" : "tus clientes"} y los que lleguen del catálogo,
            sin comisión.
          </p>
        </div>
      ) : (
        <>
          <dl className="flex flex-col gap-3">
            {/* La cifra que se cobra manda: grande y en el color del gym. */}
            <div className="flex flex-col gap-1 pt-1" data-testid="billable">
              <dt className="font-semibold text-sm">Usaron la app en {monthLong(summary.data.month)}</dt>
              <dd className="flex items-baseline gap-3">
                <span className="font-bold font-marca text-[3.25rem] text-primary tabular-nums leading-none tracking-tight">
                  {summary.data.billable}
                </span>
                <span className="text-muted-foreground text-sm leading-snug">Es lo que se cobra este mes</span>
              </dd>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Activos hoy" value={summary.data.activeToday} />
              <Stat label="Invitados sin entrar" value={summary.data.pendingInvitations} muted />
            </div>
          </dl>
          <p className="mt-2 text-muted-foreground text-xs leading-relaxed">{breakdownText(summary.data.breakdown)}</p>
          <p className="mt-3 border-primary-fill border-l-[3px] py-0.5 pl-3 text-sm leading-relaxed">
            Cuenta quien abrió la app al menos un día del mes: los clientes de tus profesionales y los que llegan del
            catálogo, sin comisión.
          </p>
          <Button variant="outline" className="mt-4 w-full" onClick={() => setOpen(true)}>
            Ver usuarios del mes
          </Button>
          <MonthUsersSheet open={open} onOpenChange={setOpen} month={summary.data.month} />
        </>
      )}
    </Panel>
  )
}

const ORIGIN_LABEL: Record<BillingUser["origin"], string> = { invited: "Invitado", catalog: "Catálogo" }

function MonthUsersSheet({
  open,
  onOpenChange,
  month,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  month: string
}) {
  const users = useBillingUsers(open)
  const items = users.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle>Usaron la app en {monthLong(month)}</SheetTitle>
          <SheetDescription>Por orden de primer uso en el mes.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 py-2">
          {users.isPending ? (
            <LoadingRows rows={5} className="py-2" />
          ) : users.isError ? (
            <div className="py-2">
              <ErrorState error={users.error} onRetry={() => users.refetch()} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={UsersRoundIcon}
              title="Nadie usó la app este mes todavía."
              description="Cuenta quien abre la app al menos un día del mes."
              className="mt-2 border-0"
            />
          ) : (
            <ul aria-label="Usuarios del mes">
              {items.map((u) => (
                <li key={u.client.id} className="flex items-center gap-3 border-b py-3 last:border-b-0">
                  <PersonAvatar name={u.client.name} image={u.client.image} className="size-9" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-bold text-sm">{u.client.name}</span>
                    <span className="text-muted-foreground text-xs">Primer uso: {longDay(u.firstUseAt)}</span>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Pill tone="neutral">{ORIGIN_LABEL[u.origin]}</Pill>
                    {u.status === "active" ? <Pill tone="success">Activo</Pill> : <Pill tone="warning">Pausado</Pill>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {users.hasNextPage ? (
            <div className="flex justify-center py-3">
              <Button variant="outline" disabled={users.isFetchingNextPage} onClick={() => users.fetchNextPage()}>
                {users.isFetchingNextPage ? "Cargando…" : "Cargar más"}
              </Button>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
