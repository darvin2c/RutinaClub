import { CheckIcon } from "lucide-react"
import type * as React from "react"
import { RutinaClubLogo, SIMBOLO } from "@/components/brand/rutina-club-logo"
import { cn } from "@/lib/utils"

/**
 * El alta de la organización: la barra con el logo y los pasos, el formulario a la izquierda y, en escritorio, lo
 * que acompaña a cada paso (la vista previa de la app) a la derecha. Con los colores de Rutina Club, aunque la
 * organización ya tenga los suyos.
 */
export function WizardLayout({
  steps,
  current,
  title,
  subtitle,
  children,
  aside,
  actions,
  footer,
  topRight,
}: {
  /** Los nombres de los pasos, en orden. */
  steps: string[]
  /** El paso actual, desde 1. */
  current: number
  title: string
  subtitle?: React.ReactNode
  children: React.ReactNode
  /** Lo que acompaña al paso (solo en pantallas anchas). */
  aside?: React.ReactNode
  /** Los botones del paso: atrás, omitir y seguir. */
  actions?: React.ReactNode
  /** Debajo de todo: cuenta, salir. */
  footer?: React.ReactNode
  topRight?: React.ReactNode
}) {
  return (
    <main className="marca-plataforma colores-plataforma flex min-h-svh flex-col bg-canvas text-foreground">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-6 px-5 sm:px-8">
          <RutinaClubLogo className="h-6 shrink-0" />
          <Stepper steps={steps} current={current} className="mx-auto max-md:hidden" />
          <div className="ml-auto flex shrink-0 items-center gap-2 text-sm md:ml-0">{topRight}</div>
        </div>
        <MobileProgress steps={steps} current={current} className="md:hidden" />
      </header>
      <div
        className={cn(
          "mx-auto grid w-full max-w-6xl flex-1 gap-10 px-5 pt-7 pb-12 sm:px-8 lg:gap-16 lg:pt-14",
          aside ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]" : "max-w-2xl",
        )}
      >
        <div className="flex min-w-0 flex-col gap-7 duration-300 animate-in fade-in-0 slide-in-from-bottom-1">
          <header className="flex flex-col gap-2">
            <p className="font-bold text-primary text-sm max-md:hidden">
              Paso {current} de {steps.length}
            </p>
            <h1 className="text-balance font-bold font-marca text-[1.75rem] leading-[1.15] tracking-[-0.02em] sm:text-[2.125rem]">
              {title}
            </h1>
            {subtitle ? <p className="max-w-prose text-muted-foreground leading-relaxed">{subtitle}</p> : null}
          </header>
          {children}
          {actions ? (
            <div className="flex flex-col-reverse gap-2.5 border-t pt-6 sm:flex-row sm:items-center">{actions}</div>
          ) : null}
          {footer ? <div className="text-muted-foreground text-sm">{footer}</div> : null}
        </div>
        {aside ? <aside className="min-w-0 max-lg:hidden">{aside}</aside> : null}
      </div>
    </main>
  )
}

function Stepper({ steps, current, className }: { steps: string[]; current: number; className?: string }) {
  return (
    <ol aria-label="Pasos" className={cn("flex items-center gap-2", className)}>
      {steps.map((label, i) => {
        const n = i + 1
        const done = n < current
        const now = n === current
        return (
          <li key={label} className="flex items-center gap-2" aria-current={now ? "step" : undefined}>
            {i > 0 ? (
              <span aria-hidden className={cn("h-px w-8 lg:w-12", done || now ? "bg-primary-fill" : "bg-border")} />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "flex size-6 items-center justify-center rounded-full font-bold text-xs tabular-nums",
                done && "bg-primary-fill text-primary-fill-foreground",
                now && "bg-foreground text-background",
                !done && !now && "border border-input text-muted-foreground",
              )}
            >
              {done ? <CheckIcon className="size-3.5" strokeWidth={3} /> : n}
            </span>
            <span className={cn("font-semibold text-sm", now ? "text-foreground" : "text-muted-foreground")}>
              <span className="sr-only">
                Paso {n}
                {done ? ", listo" : now ? ", actual" : ""}:{" "}
              </span>
              {label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** En el celular: «Paso 1 de 3 · Tu gym» y la barra por tramos. */
function MobileProgress({ steps, current, className }: { steps: string[]; current: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 px-5 pt-1 pb-3 sm:px-8", className)}>
      <p className="text-sm">
        <span className="font-bold text-primary">
          Paso {current} de {steps.length}
        </span>
        <span className="text-muted-foreground"> · {steps[current - 1]}</span>
      </p>
      <div aria-hidden className="flex gap-1.5">
        {steps.map((label, i) => (
          <span
            key={label}
            className={cn("h-1 flex-1 rounded-full", i < current ? "bg-primary-fill" : "bg-secondary")}
          />
        ))}
      </div>
    </div>
  )
}

/** La tarjeta naranja de Rutina Club, con el check: acompaña la elección del camino. */
export function PlatformCard({ title, text }: { title: string; text: string }) {
  return (
    <div className="relative isolate flex min-h-[30rem] flex-col justify-end overflow-hidden franja-plataforma rounded-[28px] bg-(--franja) p-8 text-(--franja-tinta)">
      <svg
        aria-hidden="true"
        viewBox="13 4.5 34 37"
        className="-z-10 pointer-events-none absolute -top-6 -right-16 h-80 text-(--franja-tinta)"
      >
        <path
          d={SIMBOLO.check}
          pathLength={1}
          fill="none"
          stroke="currentColor"
          strokeWidth={SIMBOLO.trazo}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="trazo-animado"
        />
      </svg>
      <p className="font-extrabold font-marca text-[2.5rem] leading-[1.05] tracking-[-0.035em]">{title}</p>
      <p className="mt-3 max-w-[18rem] font-bold text-[1.0625rem] leading-normal">{text}</p>
    </div>
  )
}
