import { DumbbellIcon } from "lucide-react"
import type * as React from "react"

/** Pantallas de entrada: tarjeta centrada sobre el lienzo. */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  brand,
}: {
  title: string
  subtitle?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
  /** Marca de la organización (invitación); sin ella, la de Rutina Club. */
  brand?: React.ReactNode
}) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-canvas p-4">
      <div className="flex w-full max-w-sm flex-col gap-5">
        {brand ?? (
          <div className="flex items-center justify-center gap-2 font-extrabold text-lg tracking-tight">
            <DumbbellIcon className="size-5" aria-hidden />
            Rutina Club
          </div>
        )}
        <section className="flex flex-col gap-5 rounded-2xl border bg-card p-6">
          <header className="flex flex-col gap-1">
            <h1 className="font-bold text-xl tracking-tight">{title}</h1>
            {subtitle ? <p className="text-muted-foreground text-sm">{subtitle}</p> : null}
          </header>
          {children}
        </section>
        {footer ? <div className="text-center text-muted-foreground text-sm">{footer}</div> : null}
      </div>
    </main>
  )
}
