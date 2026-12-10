import { useBlocker } from "@tanstack/react-router"
import { type RefObject, useRef } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

/** Pregunta antes de salir de una pantalla con cambios sin guardar. */
export function UnsavedGuard({
  dirty,
  keepsDraft = false,
}: {
  /** Un ref (para apagarlo justo antes de navegar tras guardar) o un booleano. */
  dirty: RefObject<boolean> | boolean
  keepsDraft?: boolean
}) {
  const own = useRef(false)
  own.current = typeof dirty === "boolean" ? dirty : false
  const ref = typeof dirty === "boolean" ? own : dirty
  const blocker = useBlocker({
    shouldBlockFn: () => ref.current === true,
    enableBeforeUnload: () => ref.current === true,
    withResolver: true,
  })
  const open = blocker.status === "blocked"
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && blocker.reset?.()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Salir sin guardar?</AlertDialogTitle>
          <AlertDialogDescription>
            {keepsDraft
              ? "Tus cambios quedan como borrador en este navegador y los recuperas al volver."
              : "Los cambios que hiciste aquí se perderán."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => blocker.reset?.()}>Seguir editando</AlertDialogCancel>
          <AlertDialogCancel variant="outline" onClick={() => blocker.proceed?.()}>
            Salir
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Aviso de borrador recuperado, con opción de descartarlo. */
export function RestoredDraftNotice({ onDiscard }: { onDiscard: () => void }) {
  return (
    <output className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-2.5 text-sm text-warning">
      <span className="font-semibold">Recuperamos cambios que no guardaste.</span>
      <button type="button" onClick={onDiscard} className="font-semibold underline underline-offset-2">
        Descartarlos
      </button>
    </output>
  )
}
