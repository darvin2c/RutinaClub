import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { SearchIcon, UserPlusIcon, UsersRoundIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { z } from "zod"
import { ClientStatePill } from "@/components/client-state"
import { InviteDialog } from "@/components/invite-dialog"
import { DataBar, EmptyState, ErrorState, Kbd, LoadingRows, LoadMore, PageHeader, PageShell } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { ClientFilter } from "@/lib/api-types"
import { invitableRoles } from "@/lib/permissions"
import { useClients } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { useDebounced } from "@/lib/use-debounced"
import { useRowKeys, useSlashToSearch } from "@/lib/use-keys"
import { cn } from "@/lib/utils"

const FILTERS: { key: ClientFilter; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "active", label: "Activos" },
  { key: "expiring", label: "Por vencer" },
  { key: "inactive", label: "Inactivos" },
]

export const Route = createFileRoute("/_app/clientes/")({
  validateSearch: z.object({
    estado: z.enum(["all", "active", "expiring", "inactive"]).optional().catch(undefined),
    q: z.string().optional().catch(undefined),
  }),
  component: ClientsPage,
})

function ClientsPage() {
  const { role } = useOrg()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const filter = search.estado ?? "all"
  const [q, setQ] = useState(search.q ?? "")
  const debounced = useDebounced(q.trim())
  const clients = useClients(filter, debounced)
  const [inviting, setInviting] = useState(false)
  const canInvite = invitableRoles(role).includes("client")

  useEffect(() => {
    navigate({ search: (s) => ({ ...s, q: debounced || undefined }), replace: true })
  }, [debounced, navigate])

  const list = clients.items
  const searchInput = useRef<HTMLInputElement>(null)
  useSlashToSearch(searchInput)
  const { body, rowProps, fromSearch } = useRowKeys(list.length, (i) => {
    const c = list[i]
    if (c) navigate({ to: "/clientes/$clientId", params: { clientId: c.person.id } })
  })

  return (
    <PageShell>
      <PageHeader
        title="Clientes"
        subtitle={
          clients.data
            ? clientCount(clients.total ?? list.length, clients.total === undefined && !!clients.hasNextPage)
            : "Tus clientes"
        }
        actions={
          canInvite ? (
            <Button onClick={() => setInviting(true)}>
              <UserPlusIcon />
              <span className="max-sm:sr-only">Invitar cliente</span>
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex flex-[1_1_260px]">
          <SearchIcon className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
          <Input
            ref={searchInput}
            onKeyDown={fromSearch}
            aria-keyshortcuts="/"
            aria-label="Buscar cliente"
            placeholder="Buscar por nombre o correo"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Filtrar por estado</legend>
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => navigate({ search: (s) => ({ ...s, estado: f.key === "all" ? undefined : f.key }) })}
              className={cn(
                "h-8 rounded-full border px-3 font-semibold text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                filter === f.key
                  ? "border-primary-soft bg-primary-soft text-primary-soft-foreground"
                  : "border-input bg-background hover:bg-muted",
              )}
            >
              {f.label}
            </button>
          ))}
        </fieldset>
      </div>

      {clients.isPending ? (
        <LoadingRows rows={6} />
      ) : clients.isError ? (
        <ErrorState error={clients.error} onRetry={() => clients.refetch()} />
      ) : list.length === 0 ? (
        debounced || filter !== "all" ? (
          <EmptyState icon={SearchIcon} title="Ningún cliente coincide con la búsqueda." />
        ) : (
          <EmptyState
            icon={UsersRoundIcon}
            title="Aún no tienes clientes"
            description="Invita a tu primer cliente: le llega un enlace para usar la app."
            action={
              canInvite ? (
                <Button onClick={() => setInviting(true)}>
                  <UserPlusIcon />
                  Invitar cliente
                </Button>
              ) : null
            }
          />
        )
      ) : (
        <>
          {/* Móvil: tarjetas; la tabla no entra en 390 px. */}
          <ul className={cn("flex flex-col gap-2 md:hidden", clients.isFetching && "opacity-70")}>
            {list.map((c) => (
              <li key={c.person.id}>
                <Link
                  to="/clientes/$clientId"
                  params={{ clientId: c.person.id }}
                  className="flex flex-col gap-2 rounded-xl border bg-card p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex items-center gap-2.5">
                    <PersonAvatar name={c.person.name} image={c.person.image} />
                    <span className="min-w-0 flex-1 font-bold text-sm leading-snug">{c.person.name}</span>
                    <ClientStatePill client={c} />
                  </span>
                  <span className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                    <span className="text-muted-foreground">Entrenador</span>
                    <span className="truncate">{c.trainer?.name ?? "Sin asignar"}</span>
                    <span className="text-muted-foreground">Rutina</span>
                    <span className="truncate">{c.routine?.name ?? "Sin rutina"}</span>
                    <span className="text-muted-foreground">Dieta</span>
                    <span className="truncate">{c.diet?.name ?? "Sin dieta"}</span>
                  </span>
                  <DataBar value={c.compliance.workout} label={`Cumplimiento de ${c.person.name}`} />
                </Link>
              </li>
            ))}
          </ul>
          <div
            className={cn(
              "hidden overflow-x-auto rounded-xl border bg-card md:block",
              clients.isFetching && "opacity-70",
            )}
          >
            <table className="w-full min-w-[780px] border-collapse text-sm">
              <thead>
                <tr className="bg-muted text-left text-muted-foreground text-xs">
                  <th className="px-3 py-2.5 font-bold">Cliente</th>
                  <th className="px-3 py-2.5 font-bold">Entrenador</th>
                  <th className="px-3 py-2.5 font-bold">Rutina</th>
                  <th className="px-3 py-2.5 font-bold">Dieta</th>
                  <th className="w-[150px] px-3 py-2.5 font-bold">Cumplimiento</th>
                  <th className="px-3 py-2.5 font-bold">Estado</th>
                </tr>
              </thead>
              <tbody ref={body}>
                {list.map((c, i) => (
                  <tr
                    key={c.person.id}
                    {...rowProps(i)}
                    className="cursor-pointer border-t outline-none hover:bg-muted/50 focus-visible:bg-primary-soft/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <td className="px-3 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <PersonAvatar name={c.person.name} image={c.person.image} />
                        <Link
                          to="/clientes/$clientId"
                          params={{ clientId: c.person.id }}
                          className="font-bold hover:underline"
                        >
                          {c.person.name}
                        </Link>
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {c.trainer?.name ?? <span className="text-muted-foreground">Sin asignar</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {c.routine?.name ?? <span className="text-muted-foreground">Sin rutina</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {c.diet?.name ?? <span className="text-muted-foreground">Sin dieta</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <DataBar value={c.compliance.workout} label={`Cumplimiento de ${c.person.name}`} />
                    </td>
                    <td className="px-3 py-2.5">
                      <ClientStatePill client={c} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hidden border-t px-3 py-2 text-muted-foreground text-xs md:block">
              Atajos: <Kbd>/</Kbd> buscar · <Kbd>↑</Kbd> <Kbd>↓</Kbd> moverse · <Kbd>Enter</Kbd> abrir
            </p>
          </div>
          <LoadMore
            hasMore={!!clients.hasNextPage}
            loading={clients.isFetchingNextPage}
            onMore={() => clients.fetchNextPage()}
            label="Mostrar más clientes"
          />
        </>
      )}
      {canInvite ? <InviteDialog open={inviting} onOpenChange={setInviting} defaultRole="client" /> : null}
    </PageShell>
  )
}

function clientCount(n: number, more: boolean) {
  return `${n}${more ? "+" : ""} ${n === 1 && !more ? "cliente" : "clientes"} en esta vista`
}
