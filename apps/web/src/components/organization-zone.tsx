import { useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { useId, useState } from "react"
import { toast } from "sonner"
import { FormError } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { errorMessage } from "@/lib/api"
import { ROLE_LABEL } from "@/lib/format"
import { useDeleteOrg, useTeam, useTransferOrg } from "@/lib/queries"
import { refreshMe, staffMemberships, storeOrg, useOrg } from "@/lib/session"

/** Ajustes › Organización (solo el dueño): pasarla a otra persona del equipo o eliminarla. */
export function OrganizationZone() {
  return (
    // biome-ignore lint/correctness/useUniqueElementIds: ancla fija para enlazar desde Mi cuenta (/ajustes#organizacion)
    <section id="organizacion" className="flex max-w-[560px] scroll-mt-6 flex-col gap-3">
      <h2 className="mt-2 font-bold text-[15px]">Organización</h2>
      <TransferPanel />
      <DeleteOrgPanel />
    </section>
  )
}

function TransferPanel() {
  const uid = useId()
  const { me, org } = useOrg()
  const team = useTeam()
  const transfer = useTransferOrg()
  const [target, setTarget] = useState("")
  const [confirming, setConfirming] = useState(false)
  const candidates = (team.data ?? []).filter((t) => t.person.id !== me.user.id && t.role !== "client")
  const chosen = candidates.find((c) => c.person.id === target)

  async function confirm() {
    if (!chosen || transfer.isPending) return
    const res = await transfer.mutateAsync(chosen.person.id).catch(() => null)
    if (res) {
      setConfirming(false)
      setTarget("")
      toast.success(`${org.name} ahora está a nombre de ${chosen.person.name}. Tú pasas al rol Administrador.`)
    }
  }

  return (
    <Panel title="Pasar la organización a otra persona">
      <p className="text-muted-foreground text-sm">
        Pasa a su nombre, con acceso a todo. Tú sigues en el equipo con el rol Administrador.
      </p>
      {team.isPending ? null : candidates.length === 0 ? (
        <p className="text-sm">
          Primero invita a alguien a tu equipo desde{" "}
          <Link to="/equipo" className="font-semibold text-primary">
            Equipo
          </Link>
          .
        </p>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor={`${uid}-target`} className="font-semibold">
              Pasar a
            </Label>
            <NativeSelect id={`${uid}-target`} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Elige a alguien del equipo</option>
              {candidates.map((c) => (
                <option key={c.person.id} value={c.person.id}>
                  {c.person.name} · {ROLE_LABEL[c.role]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button variant="outline" disabled={!chosen} onClick={() => setConfirming(true)}>
            Pasar organización
          </Button>
        </div>
      )}
      <Dialog open={confirming} onOpenChange={(v) => !transfer.isPending && setConfirming(v)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              ¿Pasar {org.name} a {chosen?.person.name}?
            </DialogTitle>
            <DialogDescription>
              Tú pasas al rol Administrador. Solo {chosen?.person.name} podrá devolvértela.
            </DialogDescription>
          </DialogHeader>
          <FormError message={transfer.isError ? errorMessage(transfer.error) : null} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={transfer.isPending}>
              Cancelar
            </Button>
            <Button onClick={confirm} disabled={transfer.isPending}>
              {transfer.isPending ? "Pasando…" : "Sí, pasarla"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  )
}

function DeleteOrgPanel() {
  const uid = useId()
  const { org } = useOrg()
  const del = useDeleteOrg()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState("")
  const matches = typed.trim() === org.name

  async function confirm() {
    if (!matches || del.isPending) return
    const ok = await del.mutateAsync(typed.trim()).then(
      () => true,
      () => false,
    )
    if (!ok) return
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" })
    const me = await refreshMe(queryClient).catch(() => null)
    const next = staffMemberships(me)[0]
    toast.success(`Eliminamos ${org.name}`)
    if (next) {
      storeOrg(next.org.id)
      navigate({ to: "/" })
    } else navigate({ to: "/crear-organizacion" })
  }

  return (
    <Panel title="Eliminar la organización" className="border-danger/30">
      <p className="text-muted-foreground text-sm">
        Se borran clientes, rutinas, dietas, mensajes y fotos de {org.name}. El equipo y los clientes pierden el acceso
        y les avisamos por correo. No se puede deshacer.
      </p>
      <Button variant="destructive" className="self-start" onClick={() => setOpen(true)}>
        Eliminar organización
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (del.isPending) return
          setOpen(v)
          if (!v) {
            setTyped("")
            del.reset()
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>¿Eliminar {org.name}?</DialogTitle>
            <DialogDescription>Para confirmar, escribe el nombre de la organización tal cual.</DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              confirm()
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${uid}-name`} className="font-semibold">
                Nombre de la organización
              </Label>
              <Input
                id={`${uid}-name`}
                value={typed}
                autoComplete="off"
                placeholder={org.name}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
            <FormError message={del.isError ? errorMessage(del.error) : null} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={del.isPending}>
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={!matches || del.isPending}>
                {del.isPending ? "Eliminando…" : "Eliminar para siempre"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  )
}
