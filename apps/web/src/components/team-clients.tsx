import { PencilIcon, SearchIcon, UsersIcon } from "lucide-react"
import { useDeferredValue, useId, useState } from "react"
import { toast } from "sonner"
import { ClientEditDialog } from "@/components/client-edit-dialog"
import { NativeSelect } from "@/components/native-select"
import { EmptyState, ErrorState, LoadingRows } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { errorMessage } from "@/lib/api"
import type { ClientRow, ClientsQuery, Role, TeamMember } from "@/lib/api-types"
import { ROLE_LABEL } from "@/lib/format"
import { useAssignClient, useClients } from "@/lib/queries"
import { longDay, todayIn } from "@/lib/report-format"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

/** Quién puede atender cada parte (lo mismo que valida la API). */
const CAN: Record<Slot, Role[]> = {
  trainer: ["trainer", "owner", "admin"],
  nutritionist: ["nutritionist", "owner", "admin"],
}
type Slot = "trainer" | "nutritionist"
const SLOT_LABEL: Record<Slot, string> = { trainer: "Entrenador", nutritionist: "Nutricionista" }
const NONE = ""

/** El filtro de la lista: todos, los que no tienen a alguien, o los de un profesional. */
type Filter = "all" | "missing:trainer" | "missing:nutritionist" | `staff:${string}`

function queryOf(filter: Filter, q: string): ClientsQuery {
  const base = { q: q.trim() || undefined }
  if (filter === "missing:trainer") return { ...base, missing: "trainer" }
  if (filter === "missing:nutritionist") return { ...base, missing: "nutritionist" }
  if (filter.startsWith("staff:")) return { ...base, staffId: filter.slice(6) }
  return base
}

const first = (name: string) => name.split(" ")[0] ?? name

/**
 * Clientes de la organización y quién los atiende (§12): el dueño o un administrador asigna y reasigna al entrenador
 * y al nutricionista. Los planes no se hacen aquí: se hacen en la app.
 */
export function TeamClients({ team }: { team: TeamMember[] }) {
  const uid = useId()
  const [filter, setFilter] = useState<Filter>("all")
  const [search, setSearch] = useState("")
  const q = useDeferredValue(search)
  const query = useClients(queryOf(filter, q))
  const assign = useAssignClient()
  const pros = team.filter((m) => m.role === "trainer" || m.role === "nutritionist")
  const optionsFor = (slot: Slot) => team.filter((m) => CAN[slot].includes(m.role))
  const rows = query.data?.pages.flatMap((p) => p.items) ?? []
  const total = query.data?.pages[0]?.total
  const { org } = useOrg()
  const today = todayIn(org.timezone)
  const [editing, setEditing] = useState<ClientRow | null>(null)
  // El de la lista más reciente (al guardar, la fila cambia).
  const editingRow = editing ? (rows.find((r) => r.person.id === editing.person.id) ?? editing) : null

  /** Correo y, si la tiene, hasta cuándo va su membresía («vencida» si ya pasó). */
  const sub = (c: ClientRow) => {
    const m = c.membershipEndsAt
    if (!m) return c.person.email
    return `${c.person.email} · ${m < today ? "membresía vencida el" : "membresía hasta el"} ${longDay(m, today)}`
  }
  const editButton = (c: ClientRow) => (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Membresía y notas de ${c.person.name}`}
      title="Membresía y notas"
      onClick={() => setEditing(c)}
    >
      <PencilIcon />
    </Button>
  )

  const change = (client: ClientRow, slot: Slot, value: string) => {
    const pro = team.find((m) => m.person.id === value)
    const patch = slot === "trainer" ? { trainerId: value || null } : { nutritionistId: value || null }
    assign.mutate(
      { userId: client.person.id, patch },
      {
        onSuccess: () =>
          toast.success(
            pro
              ? `${first(pro.person.name)} atiende ahora ${slot === "trainer" ? "el entrenamiento" : "la dieta"} de ${first(client.person.name)}`
              : `${first(client.person.name)} queda sin ${SLOT_LABEL[slot].toLowerCase()}`,
          ),
        onError: (err) => toast.error(errorMessage(err)),
      },
    )
  }

  const select = (client: ClientRow, slot: Slot, className?: string) => {
    const current = (slot === "trainer" ? client.trainer : client.nutritionist)?.id ?? NONE
    const options = optionsFor(slot)
    // Alguien que ya no está en el equipo (o sin el rol) sigue a la vista hasta que se cambie.
    const stale = current && !options.some((m) => m.person.id === current)
    return (
      <NativeSelect
        aria-label={`${SLOT_LABEL[slot]} de ${client.person.name}`}
        value={current}
        disabled={assign.isPending && assign.variables?.userId === client.person.id}
        onChange={(e) => change(client, slot, e.target.value)}
        className={className}
      >
        <option value={NONE}>Sin {SLOT_LABEL[slot].toLowerCase()}</option>
        {stale ? (
          <option value={current}>{(slot === "trainer" ? client.trainer : client.nutritionist)?.name}</option>
        ) : null}
        {options.map((m) => (
          <option key={m.person.id} value={m.person.id}>
            {m.person.name} · {m.title ?? ROLE_LABEL[m.role]}
          </option>
        ))}
      </NativeSelect>
    )
  }

  const th = "whitespace-nowrap px-3 pb-3 font-semibold text-muted-foreground text-sm"
  const filtered = filter !== "all" || q.trim() !== ""
  return (
    <section aria-labelledby={`${uid}-h`} className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <header className="flex flex-col gap-1">
        <h2 id={`${uid}-h`} className="font-bold text-lg">
          Clientes
        </h2>
        <p className="text-muted-foreground text-sm">
          Quién atiende a cada cliente, hasta cuándo va su membresía y las notas del equipo. Las rutinas y las dietas
          las arma cada profesional en la app.
        </p>
      </header>
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-[2_1_240px]">
          <span className="sr-only">Buscar cliente</span>
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o correo"
            className="pl-9"
          />
        </label>
        <NativeSelect
          aria-label="Mostrar"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
          className="flex-[1_1_200px]"
        >
          <option value="all">Todos los clientes</option>
          <option value="missing:trainer">Sin entrenador</option>
          <option value="missing:nutritionist">Sin nutricionista</option>
          {pros.length ? (
            <optgroup label="De un profesional">
              {pros.map((m) => (
                <option key={m.person.id} value={`staff:${m.person.id}`}>
                  {m.person.name}
                </option>
              ))}
            </optgroup>
          ) : null}
        </NativeSelect>
      </div>

      {query.isPending ? (
        <LoadingRows rows={4} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={UsersIcon}
          className="border-0"
          title={
            filter === "missing:trainer"
              ? "Todos tienen entrenador"
              : filter === "missing:nutritionist"
                ? "Todos tienen nutricionista"
                : filtered
                  ? "Nadie coincide"
                  : "Aún no hay clientes"
          }
          description={filtered ? undefined : "Tus profesionales invitan a sus clientes desde la app."}
        />
      ) : (
        <>
          {/* En el celular, una ficha por cliente con sus dos selectores. */}
          <ul className="-mx-1 flex flex-col md:hidden">
            {rows.map((c) => (
              <li
                key={c.person.id}
                data-testid="client-assign-card"
                className="flex flex-col gap-2.5 border-b px-1 py-3 last:border-b-0"
              >
                <span className="flex items-center gap-3">
                  <PersonAvatar name={c.person.name} image={c.person.image} className="size-9" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-bold text-[15px]">{c.person.name}</span>
                    <span className="text-muted-foreground text-sm">{sub(c)}</span>
                  </span>
                  {editButton(c)}
                </span>
                <span className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {select(c, "trainer")}
                  {select(c, "nutritionist")}
                </span>
              </li>
            ))}
          </ul>
          <div className="relative -mx-1 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b">
                  <th className={cn(th, "pl-1")}>Cliente</th>
                  <th className={th}>Entrenador</th>
                  <th className={th}>Nutricionista</th>
                  <th className={cn(th, "w-10 pr-1")}>
                    <span className="sr-only">Membresía y notas</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.person.id} className="border-b last:border-b-0" data-testid="client-assign">
                    <td className="py-3 pr-3 pl-1">
                      <span className="flex items-center gap-3">
                        <PersonAvatar name={c.person.name} image={c.person.image} className="size-9" />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate font-bold text-[15px]">{c.person.name}</span>
                          <span className="truncate text-muted-foreground text-sm">{sub(c)}</span>
                        </span>
                      </span>
                    </td>
                    <td className="w-[30%] px-3">{select(c, "trainer")}</td>
                    <td className="w-[30%] px-3">{select(c, "nutritionist")}</td>
                    <td className="pr-1 pl-3 text-right">{editButton(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {query.hasNextPage ? (
            <Button
              variant="secondary"
              className="self-center"
              onClick={() => query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
            >
              {query.isFetchingNextPage
                ? "Cargando…"
                : `Ver más${total !== undefined ? ` (${rows.length} de ${total})` : ""}`}
            </Button>
          ) : null}
        </>
      )}
      {editingRow ? (
        <ClientEditDialog client={editingRow} open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} />
      ) : null}
    </section>
  )
}
