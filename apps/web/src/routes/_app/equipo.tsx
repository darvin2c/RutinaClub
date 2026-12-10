import { createFileRoute } from "@tanstack/react-router"
import { BriefcaseIcon, MailIcon, Trash2Icon, UserPlusIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyLink, InviteDialog } from "@/components/invite-dialog"
import { NativeSelect } from "@/components/native-select"
import { EmptyState, ErrorState, Forbidden, LoadingRows, PageHeader, PageShell, Panel } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button } from "@/components/ui/button"
import { errorMessage } from "@/lib/api"
import type { Role } from "@/lib/api-types"
import { formatDate, ROLE_LABEL } from "@/lib/format"
import { invitableRoles, isManager } from "@/lib/permissions"
import { useCancelInvitation, useChangeRole, useInvitations, useRemoveMember, useTeam } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/equipo")({ component: TeamPage })

const STAFF_ROLES: Role[] = ["admin", "trainer", "nutritionist"]

function TeamPage() {
  const { role } = useOrg()
  return isManager(role) ? <TeamContent /> : <Forbidden />
}

function TeamContent() {
  const { role, me } = useOrg()
  const team = useTeam()
  const invitations = useInvitations()
  const changeRole = useChangeRole()
  const removeMember = useRemoveMember()
  const cancel = useCancelInvitation()
  const [inviting, setInviting] = useState(false)
  const [showLink, setShowLink] = useState<string | null>(null)
  const pending = (invitations.data ?? []).filter((i) => i.status === "pending" || !i.status)

  return (
    <PageShell>
      <PageHeader
        title="Equipo"
        subtitle="Quién trabaja contigo y qué puede hacer."
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlusIcon />
            <span className="max-sm:sr-only">Invitar</span>
          </Button>
        }
      />
      <Panel title="Miembros">
        {team.isPending ? (
          <LoadingRows rows={3} />
        ) : team.isError ? (
          <ErrorState error={team.error} onRetry={() => team.refetch()} />
        ) : team.data.length === 0 ? (
          <EmptyState icon={BriefcaseIcon} title="Aún no hay equipo" className="border-0" />
        ) : (
          <ul className="flex flex-col">
            {team.data.map((m) => {
              const isOwner = m.role === "owner"
              const isMe = m.person.id === me.user.id
              const editable = !isOwner && !isMe && (role === "owner" || m.role !== "admin" || role === "admin")
              return (
                <li key={m.person.id} className="flex flex-wrap items-center gap-3 border-t py-2.5 first:border-t-0">
                  <PersonAvatar name={m.person.name} image={m.person.image} className="size-9" />
                  <div className="flex min-w-0 flex-[1_1_180px] flex-col">
                    <span className="truncate font-bold text-sm">
                      {m.person.name}
                      {isMe ? <span className="font-normal text-muted-foreground"> (tú)</span> : null}
                    </span>
                    <span className="truncate text-muted-foreground text-xs">
                      {m.person.email}
                      {m.role === "trainer" || m.role === "nutritionist"
                        ? ` · ${m.clientsCount} ${m.clientsCount === 1 ? "cliente" : "clientes"}`
                        : ""}
                    </span>
                  </div>
                  {editable ? (
                    <div className="flex items-center gap-1 max-sm:w-full max-sm:pl-12">
                      <NativeSelect
                        aria-label={`Rol de ${m.person.name}`}
                        value={m.role}
                        className="flex-1 sm:w-40 sm:flex-none"
                        disabled={changeRole.isPending}
                        onChange={(e) =>
                          changeRole.mutate(
                            { userId: m.person.id, role: e.target.value as Role },
                            {
                              onSuccess: () => toast.success("Rol cambiado"),
                              onError: (err) => toast.error(errorMessage(err)),
                            },
                          )
                        }
                      >
                        {STAFF_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </NativeSelect>
                      <ConfirmButton
                        variant="ghost"
                        size="icon-sm"
                        icon={<Trash2Icon />}
                        ariaLabel={`Quitar a ${m.person.name}`}
                        title={`¿Quitar a ${m.person.name} del equipo?`}
                        description="Pierde el acceso. Sus clientes quedan sin asignar para que los reasignes; rutinas y dietas se quedan."
                        confirmLabel="Quitar"
                        onConfirm={() =>
                          removeMember.mutate(m.person.id, {
                            onSuccess: () => toast.success("Quitado del equipo"),
                            onError: (err) => toast.error(errorMessage(err)),
                          })
                        }
                      />
                    </div>
                  ) : (
                    <span className="font-semibold text-muted-foreground text-sm">{ROLE_LABEL[m.role]}</span>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>

      <Panel title="Invitaciones pendientes">
        {invitations.isPending ? (
          <LoadingRows rows={2} />
        ) : invitations.isError ? (
          <ErrorState error={invitations.error} onRetry={() => invitations.refetch()} />
        ) : pending.length === 0 ? (
          <p className="text-muted-foreground text-sm">No hay invitaciones pendientes.</p>
        ) : (
          <ul className="flex flex-col">
            {pending.map((inv) => {
              const link = `${window.location.origin}/invitacion/${inv.id}`
              return (
                <li key={inv.id} className="flex flex-col gap-2 border-t py-2.5 first:border-t-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <MailIcon className="size-4 text-muted-foreground" aria-hidden />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="break-all font-semibold text-sm sm:truncate">{inv.email}</span>
                      <span className="text-muted-foreground text-xs">
                        {ROLE_LABEL[inv.role]} · vence el {formatDate(inv.expiresAt)} · invitó {inv.invitedBy.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 max-sm:w-full max-sm:justify-end max-sm:pl-7">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setShowLink(showLink === inv.id ? null : inv.id)}
                      >
                        Copiar enlace
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Cancelar invitación a ${inv.email}`}
                        disabled={cancel.isPending}
                        onClick={() =>
                          cancel.mutate(inv.id, {
                            onSuccess: () => toast.success("Invitación cancelada"),
                            onError: (err) => toast.error(errorMessage(err)),
                          })
                        }
                      >
                        <XIcon />
                      </Button>
                    </div>
                  </div>
                  {showLink === inv.id ? <CopyLink link={link} /> : null}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        defaultRole={invitableRoles(role).includes("trainer") ? "trainer" : "client"}
        title="Invitar al equipo"
      />
    </PageShell>
  )
}
