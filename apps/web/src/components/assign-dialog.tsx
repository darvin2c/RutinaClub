import { useId, useState } from "react"
import { FormError } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { LoadingRows } from "@/components/page"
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
import { todayISO } from "@/lib/format"

/** Elegir una plantilla y una fecha de inicio. La API crea una copia para el cliente. */
export function AssignDialog({
  open,
  onOpenChange,
  title,
  description,
  templates,
  loading,
  pending,
  error,
  onAssign,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  templates: { id: string; name: string }[]
  loading: boolean
  pending: boolean
  error: unknown
  onAssign: (templateId: string, startDate: string) => void
}) {
  const uid = useId()
  const [templateId, setTemplateId] = useState("")
  const [startDate, setStartDate] = useState(todayISO())
  const chosen = templateId || templates[0]?.id || ""
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {loading ? (
          <LoadingRows rows={2} />
        ) : templates.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aún no hay plantillas. Crea una primero.</p>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (chosen && startDate) onAssign(chosen, startDate)
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${uid}-assign-template`} className="font-semibold">
                Plantilla
              </Label>
              <NativeSelect
                id={`${uid}-assign-template`}
                value={chosen}
                onChange={(e) => setTemplateId(e.target.value)}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${uid}-assign-start`} className="font-semibold">
                Empieza el
              </Label>
              <Input
                id={`${uid}-assign-start`}
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <FormError message={error ? errorMessage(error) : null} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending || !startDate}>
                {pending ? "Asignando…" : "Asignar"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
