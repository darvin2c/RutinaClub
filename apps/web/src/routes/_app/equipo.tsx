import { createFileRoute } from "@tanstack/react-router"
import { BriefcaseIcon, EllipsisVerticalIcon, MailPlusIcon, Trash2Icon, UserPlusIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { AccountUsersCard } from "@/components/account-users"
import { CopyLink, InviteDialog } from "@/components/invite-dialog"
import { EmptyState, ErrorState, Forbidden, LoadingRows, PageHeader, PageShell, Pill } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { TeamClients } from "@/components/team-clients"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/api"
import type { Discipline, Invitation, Role, TeamMember } from "@/lib/api-types"
import { ROLE_LABEL } from "@/lib/format"
import { canSee, canSeeBilling } from "@/lib/permissions"
import {
  useBillingSummary,
  useCancelInvitation,
  useChangeDisciplines,
  useChangeRole,
  useInvitations,
  useRemoveMember,
  useResendInvitation,
  useTeam,
} from "@/lib/queries"
import { formatDecimal, lastUse, longDay, teamSubtitle, todayIn } from "@/lib/report-format"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/_app/equipo")({
  // `persona`: viene del resumen de Reportes; resalta a esa persona y la trae a la vista.
  validateSearch: z.object({ persona: z.string().optional().catch(undefined) }),
  component: TeamPage,
})

const STAFF_ROLES: Role[] = ["trainer", "nutritionist", "admin"]
const PROFESSIONALS: Role[] = ["trainer", "nutritionist"]

const DISCIPLINE_LABEL: Record<Discipline, string> = { training: "Entrenamiento", nutrition: "Nutrición" }
const DISCIPLINES: Discipline[] = ["training", "nutrition"]

/** «Entrenamiento», «Nutrición» o «Entrenamiento y nutrición». */
export function disciplinesText(list: Discipline[]): string {
  const sorted = DISCIPLINES.filter((d) => list.includes(d))
  if (sorted.length === 2) return "Entrenamiento y nutrición"
  return sorted.map((d) => DISCIPLINE_LABEL[d]).join("")
}

function TeamPage() {
  const { role, org } = useOrg()
  if (canSee(role, org.kind, "equipo")) return <TeamContent />
  return (
    <Forbidden
      title={
        org.kind === "gym"
          ? "Esta sección es para el dueño y los administradores."
          : "El equipo se administra en los gimnasios."
      }
      description={
        org.kind === "gym"
          ? "Si necesitas cambiar algo aquí, pídeselo a alguno de ellos."
          : "Tu trabajo con clientes está en la app Rutina Club."
      }
    />
  )
}

/** La pastilla del catálogo: «Visible · 4,9», «Oculto» o «—» si no tiene perfil. */
export function CatalogPill({ catalog }: { catalog: TeamMember["catalog"] }) {
  if (!catalog) return <span className="text-muted-foreground">—</span>
  if (!catalog.visible) return <Pill tone="neutral">Oculto</Pill>
  return (
    <Pill tone="success" className="gap-1.5">
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      Visible{catalog.rating === null ? "" : ` · ${formatDecimal(catalog.rating)}`}
    </Pill>
  )
}

function TeamContent() {
  const { role, org } = useOrg()
  const team = useTeam()
  const billing = useBillingSummary(canSeeBilling(role, org.kind))
  const [inviting, setInviting] = useState(false)
  const pros = (team.data ?? []).filter((m) => PROFESSIONALS.includes(m.role)).length

  return (
    <PageShell>
      <PageHeader
        title="Equipo"
        subtitle={
          team.isPending ? (
            <Skeleton className="h-5 w-56" />
          ) : (
            teamSubtitle(pros, billing.data ? billing.data.activeToday : null)
          )
        }
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlusIcon />
            <span className="max-sm:sr-only">Invitar profesional</span>
          </Button>
        }
      />
      <div className="flex flex-wrap items-start gap-4">
        <section className="flex min-w-0 flex-[3_1_560px] flex-col gap-5 rounded-xl border bg-card p-5">
          <Members query={team} />
          <PendingInvitations onInvite={() => setInviting(true)} />
        </section>
        <AccountUsersCard className="flex-[1.3_1_300px] p-5" />
      </div>
      {team.data ? <TeamClients team={team.data} /> : null}
      <InviteDialog open={inviting} onOpenChange={setInviting} defaultRole="trainer" title="Invitar profesional" />
    </PageShell>
  )
}

function Members({ query }: { query: ReturnType<typeof useTeam> }) {
  const { role, me, org } = useOrg()
  // Aquí y no en cada fila: al quitar a alguien su fila se va enseguida (optimista) y el aviso tiene que llegar igual.
  const changeRole = useChangeRole()
  const changeDisciplines = useChangeDisciplines()
  const removeMember = useRemoveMember()
  const { persona } = Route.useSearch()
  const listRef = useRef<HTMLDivElement>(null)
  const loaded = query.isSuccess
  // Con `?persona=`: trae a la vista su fila (la tabla) o su ficha (el celular), la que se vea.
  useEffect(() => {
    if (!loaded || !persona) return
    const found = listRef.current?.querySelectorAll<HTMLElement>(`[data-person="${CSS.escape(persona)}"]`) ?? []
    const visible = [...found].find((el) => el.offsetParent !== null)
    visible?.scrollIntoView({ block: "center", behavior: "smooth" })
  }, [loaded, persona])
  const now = new Date()
  const th = "whitespace-nowrap px-3 pb-3 font-semibold text-muted-foreground text-sm"
  if (query.isPending) return <LoadingRows rows={4} />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (query.data.length === 0) return <EmptyState icon={BriefcaseIcon} title="Aún no hay equipo" className="border-0" />
  const actionsFor = (m: TeamMember) => {
    const isMe = m.person.id === me.user.id
    // El rol y quitarlo: nunca al dueño ni a uno mismo. Qué hace (disciplinas): a cualquiera, también al dueño.
    const editable = m.role !== "owner" && !isMe && (role === "owner" || m.role !== "admin" || role === "admin")
    return (
      <MemberActions
        member={m}
        roleEditable={editable}
        onDisciplines={(next) =>
          changeDisciplines.mutate(
            { userId: m.person.id, disciplines: next },
            {
              onSuccess: () => toast.success(`${m.person.name.split(" ")[0]}: ${disciplinesText(next).toLowerCase()}`),
              onError: (err) => toast.error(errorMessage(err)),
            },
          )
        }
        onRole={(next) =>
          changeRole.mutate(
            { userId: m.person.id, role: next },
            {
              onSuccess: () => toast.success("Rol cambiado"),
              onError: (err) => toast.error(errorMessage(err)),
            },
          )
        }
        onRemove={() =>
          removeMember.mutate(m.person.id, {
            onSuccess: () => toast.success("Quitado del equipo"),
            onError: (err) => toast.error(errorMessage(err)),
          })
        }
      />
    )
  }
  const focusRow = "bg-primary-soft/70 shadow-[inset_3px_0_0_var(--primary-fill)]"
  return (
    <div ref={listRef} className="contents">
      {/* En el celular, una lista: todo a la vista y el menú siempre a mano (sin desplazar la tabla). */}
      <ul className="-mx-1 flex flex-col md:hidden">
        {query.data.map((m) => {
          const isMe = m.person.id === me.user.id
          const works = PROFESSIONALS.includes(m.role)
          return (
            <li
              key={m.person.id}
              className={cn(
                "flex items-start gap-3 border-b px-1 py-3 transition-colors last:border-b-0",
                persona === m.person.id && cn(focusRow, "rounded-lg border-b-transparent px-3"),
              )}
              data-testid="team-member-card"
              data-person={m.person.id}
              data-focused={persona === m.person.id || undefined}
            >
              <PersonAvatar name={m.person.name} image={m.person.image} className="size-10" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-bold text-[15px]">
                  {m.person.name}
                  {isMe ? <span className="font-normal text-muted-foreground"> (tú)</span> : null}
                </span>
                <span className="truncate text-muted-foreground text-sm">
                  {m.title ?? ROLE_LABEL[m.role]}
                  {m.disciplines.length ? ` · ${disciplinesText(m.disciplines)}` : ""}
                  {works || m.clientsCount > 0
                    ? ` · ${m.clientsCount} ${m.clientsCount === 1 ? "cliente" : "clientes"}`
                    : ""}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
                  {m.catalog ? <CatalogPill catalog={m.catalog} /> : null}
                  <span>Último uso: {lastUse(m.lastActiveAt, now, org.timezone)}</span>
                </span>
              </span>
              <span className="shrink-0">{actionsFor(m)}</span>
            </li>
          )
        })}
      </ul>
      <div className="relative -mx-1 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead>
            <tr className="border-b">
              <th className={cn(th, "pl-1")}>Persona</th>
              <th className={th}>Rol</th>
              <th className={cn(th, "text-right")}>Clientes</th>
              <th className={th}>En el catálogo</th>
              <th className={th}>Último uso</th>
              <th className={cn(th, "w-10 pr-1")}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {query.data.map((m) => {
              const isMe = m.person.id === me.user.id
              const works = PROFESSIONALS.includes(m.role)
              return (
                <tr
                  key={m.person.id}
                  className={cn("border-b transition-colors last:border-b-0", persona === m.person.id && focusRow)}
                  data-testid="team-member"
                  data-person={m.person.id}
                  data-focused={persona === m.person.id || undefined}
                  aria-current={persona === m.person.id || undefined}
                >
                  <td className={cn("py-3 pr-3 pl-1", persona === m.person.id && "pl-3")}>
                    <span className="flex items-center gap-3">
                      <PersonAvatar name={m.person.name} image={m.person.image} className="size-10" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-bold text-[15px]">
                          {m.person.name}
                          {isMe ? <span className="font-normal text-muted-foreground"> (tú)</span> : null}
                        </span>
                        <span className="truncate text-muted-foreground text-sm">{m.person.email}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 text-[15px]">
                    <span className="flex flex-col">
                      <span>{m.title ?? ROLE_LABEL[m.role]}</span>
                      {m.disciplines.length ? (
                        <span className="text-muted-foreground text-sm">{disciplinesText(m.disciplines)}</span>
                      ) : null}
                    </span>
                  </td>
                  <td className="px-3 text-right text-[15px] tabular-nums">
                    {works || m.clientsCount > 0 ? m.clientsCount : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3">
                    <CatalogPill catalog={m.catalog} />
                  </td>
                  <td className="whitespace-nowrap px-3 text-[15px]">{lastUse(m.lastActiveAt, now, org.timezone)}</td>
                  <td className="pr-1 pl-3 text-right">{actionsFor(m)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function MemberActions({
  member,
  roleEditable,
  onDisciplines,
  onRole,
  onRemove,
}: {
  member: TeamMember
  roleEditable: boolean
  onDisciplines: (disciplines: Discipline[]) => void
  onRole: (role: Role) => void
  onRemove: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const name = member.person.name
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones para ${name}`} />}>
          <EllipsisVerticalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Qué hace</DropdownMenuLabel>
            {DISCIPLINES.map((d) => {
              const on = member.disciplines.includes(d)
              // Al menos una: sin ninguna no aparece en el catálogo con lo que hace.
              const last = on && member.disciplines.length === 1
              return (
                <DropdownMenuCheckboxItem
                  key={d}
                  checked={on}
                  disabled={last}
                  onCheckedChange={(checked) =>
                    onDisciplines(checked ? [...member.disciplines, d] : member.disciplines.filter((x) => x !== d))
                  }
                >
                  {DISCIPLINE_LABEL[d]}
                </DropdownMenuCheckboxItem>
              )
            })}
          </DropdownMenuGroup>
          {roleEditable ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Rol</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={member.role}
                  onValueChange={(value) => {
                    if (value !== member.role) onRole(value as Role)
                  }}
                >
                  {STAFF_ROLES.map((r) => (
                    <DropdownMenuRadioItem key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
                <Trash2Icon />
                Quitar del equipo
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar a {name} del equipo?</AlertDialogTitle>
            <AlertDialogDescription>
              Pierde el acceso. Sus clientes quedan sin asignar: pásalos a otra persona en «Clientes», más abajo. Sus
              rutinas y dietas se quedan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogCancel variant="destructive" onClick={onRemove}>
              Quitar
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/** Las invitaciones al equipo (desde el panel no se invitan clientes). */
export const staffInvitations = (list: Invitation[]) =>
  list.filter((i) => i.role !== "client" && (i.status === "pending" || !i.status))

function PendingInvitations({ onInvite }: { onInvite: () => void }) {
  const { org } = useOrg()
  const invitations = useInvitations()
  const cancel = useCancelInvitation()
  const resend = useResendInvitation()
  const [links, setLinks] = useState<Record<string, string>>({})
  const pending = staffInvitations(invitations.data ?? [])
  const today = todayIn(org.timezone)

  return (
    <div className="flex flex-col gap-3 border-t pt-5">
      <h2 className="font-bold text-[15px] tracking-tight">Invitaciones pendientes</h2>
      {invitations.isPending ? (
        <LoadingRows rows={2} />
      ) : invitations.isError ? (
        <ErrorState error={invitations.error} onRetry={() => invitations.refetch()} />
      ) : pending.length === 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-dashed p-4">
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-soft-foreground"
          >
            <MailPlusIcon className="size-5" />
          </span>
          <span className="flex min-w-0 flex-[1_1_220px] flex-col">
            <span className="font-semibold text-sm">Nadie está esperando entrar</span>
            <span className="text-muted-foreground text-sm">
              Invita a un entrenador o nutricionista por correo o con un enlace para WhatsApp.
            </span>
          </span>
          <Button variant="outline" onClick={onInvite} className="max-sm:w-full">
            <UserPlusIcon />
            Invitar profesional
          </Button>
        </div>
      ) : (
        <ul className="flex flex-col">
          {pending.map((inv) => {
            const who = inv.name ?? inv.email ?? "Invitación por enlace"
            return (
              <li key={inv.id} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <PersonAvatar name={who} className="size-10" />
                  <div className="flex min-w-0 flex-[1_1_200px] flex-col">
                    <span className="break-all font-bold text-[15px] sm:truncate">{who}</span>
                    <span className="text-muted-foreground text-sm">
                      {ROLE_LABEL[inv.role]} · vence el {longDay(inv.expiresAt, today)} ·{" "}
                      {inv.channel === "link" ? "por enlace" : inv.name && inv.email ? inv.email : "por correo"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-end">
                    <Button
                      variant="outline"
                      disabled={resend.isPending}
                      aria-label={`Reenviar invitación a ${who}`}
                      onClick={() =>
                        resend.mutate(inv.id, {
                          onSuccess: (res) => {
                            toast.success("Invitación reenviada", { description: "Vence en 7 días." })
                            const link = res.link
                            if (link) setLinks((l) => ({ ...l, [inv.id]: link }))
                          },
                          onError: (err) => toast.error(errorMessage(err)),
                        })
                      }
                    >
                      Reenviar
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={`Cancelar invitación a ${who}`}
                      disabled={cancel.isPending}
                      onClick={() =>
                        cancel.mutate(inv.id, {
                          onSuccess: () => toast.success("Invitación cancelada"),
                          onError: (err) => toast.error(errorMessage(err)),
                        })
                      }
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
                {links[inv.id] ? <CopyLink link={links[inv.id] as string} /> : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
