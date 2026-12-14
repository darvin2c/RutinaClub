import { useEffect, useId, useState } from "react"
import { toast } from "sonner"
import { FormError } from "@/components/form"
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
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/api"
import type { ClientRow } from "@/lib/api-types"
import { useClientDetail, useUpdateClient } from "@/lib/queries"

const NOTES_MAX = 4000

/**
 * Lo administrativo de un cliente, que solo ve el equipo: hasta cuándo pagó su membresía (con eso la app avisa
 * «membresía por vencer») y las notas del equipo, las mismas que se ven en su ficha de la app.
 */
export function ClientEditDialog({
  client,
  open,
  onOpenChange,
}: {
  client: ClientRow
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const uid = useId()
  const detail = useClientDetail(client.person.id, open)
  const update = useUpdateClient()
  const [membership, setMembership] = useState(client.membershipEndsAt ?? "")
  const [notes, setNotes] = useState("")

  // Al abrir: lo guardado (las notas llegan con el detalle).
  useEffect(() => {
    if (!open) return
    setMembership(client.membershipEndsAt ?? "")
    update.reset()
  }, [open, client.membershipEndsAt, update.reset])
  useEffect(() => {
    if (open && detail.data) setNotes(detail.data.notes ?? "")
  }, [open, detail.data])

  const first = client.person.name.split(" ")[0] ?? client.person.name
  const savedNotes = detail.data?.notes ?? ""
  const dirty =
    membership !== (client.membershipEndsAt ?? "") || (detail.isSuccess && notes.trim() !== savedNotes.trim())

  function save() {
    const patch: { membershipEndsAt?: string | null; notes?: string | null } = {}
    if (membership !== (client.membershipEndsAt ?? "")) patch.membershipEndsAt = membership || null
    if (detail.isSuccess && notes.trim() !== savedNotes.trim()) patch.notes = notes.trim() || null
    update.mutate(
      { userId: client.person.id, patch },
      {
        onSuccess: () => {
          toast.success(`Guardado: ${first}`)
          onOpenChange(false)
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{client.person.name}</DialogTitle>
          <DialogDescription>Esto solo lo ve el equipo. {first} no lo ve en la app.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (dirty) save()
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-membership`} className="font-bold">
              Su membresía vence
            </Label>
            <div className="flex gap-2">
              <Input
                id={`${uid}-membership`}
                type="date"
                value={membership}
                onChange={(e) => setMembership(e.target.value)}
                className="min-w-0 flex-1"
              />
              {membership ? (
                <Button type="button" variant="outline" onClick={() => setMembership("")}>
                  Quitar
                </Button>
              ) : null}
            </div>
            <p className="text-muted-foreground text-xs leading-normal">
              Una semana antes, quien lo atiende ve «membresía por vencer» en la app. Sin fecha, no hay aviso.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-notes`} className="font-bold">
              Notas del equipo
            </Label>
            <Textarea
              id={`${uid}-notes`}
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, NOTES_MAX))}
              disabled={!detail.isSuccess}
              placeholder={detail.isPending ? "Cargando…" : "Le cuesta madrugar; mejor por la tarde."}
              rows={4}
            />
            <p className="text-muted-foreground text-xs leading-normal">
              Las mismas que el equipo ve en su ficha de la app.
            </p>
            {detail.isError ? (
              <FormError message={`No pudimos traer sus notas. ${errorMessage(detail.error)}`} />
            ) : null}
          </div>
          <FormError message={update.isError ? errorMessage(update.error) : null} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!dirty || update.isPending}>
              {update.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
