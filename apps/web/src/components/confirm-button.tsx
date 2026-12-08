import type { ReactNode } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

/** Botón que pide confirmar algo que no se deshace. */
export function ConfirmButton({
  label,
  icon,
  title,
  description,
  confirmLabel,
  pending,
  onConfirm,
  variant = "outline",
  size = "default",
  ariaLabel,
}: {
  label?: string
  icon?: ReactNode
  title: string
  description?: string
  confirmLabel: string
  pending?: boolean
  onConfirm: () => void
  variant?: "outline" | "ghost" | "destructive"
  size?: "default" | "sm" | "icon-sm"
  ariaLabel?: string
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button variant={variant} size={size} aria-label={ariaLabel ?? label} disabled={pending} />}
      >
        {icon}
        {label && size !== "icon-sm" ? <span className="max-sm:sr-only">{label}</span> : null}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogCancel variant="destructive" onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
