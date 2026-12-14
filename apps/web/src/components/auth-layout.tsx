import type * as React from "react"
import { RutinaClubLogo, SIMBOLO } from "@/components/brand/rutina-club-logo"
import { cn } from "@/lib/utils"

/**
 * Pantallas de entrada: la marca a sangre y el formulario en una hoja que sube sobre ella (en el teléfono) o
 * a su lado (en escritorio). Sin `brand` habla Rutina Club: el naranja Check con letra blanca en negrita. Con `brand`
 * (invitación) la franja toma el color del gym y la plataforma queda como firma.
 */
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
    <main
      className={cn(
        "marca-plataforma flex min-h-svh flex-col bg-card lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]",
        brand ? null : "colores-plataforma",
      )}
    >
      {brand ? <GymBand>{brand}</GymBand> : <PlatformBand />}
      <div className="relative z-10 -mt-7 flex flex-1 flex-col rounded-t-[28px] bg-card px-5 pt-8 pb-10 sm:px-8 lg:mt-0 lg:justify-center lg:rounded-none lg:px-16 lg:py-14">
        <div className="mx-auto flex w-full max-w-sm flex-col gap-6">
          <header className="flex flex-col gap-1.5">
            <h1 className="text-balance font-bold font-marca text-[1.9375rem] leading-[1.15] tracking-[-0.02em]">
              {title}
            </h1>
            {subtitle ? <p className="text-muted-foreground">{subtitle}</p> : null}
          </header>
          {children}
          {footer ? <div className="text-muted-foreground text-sm">{footer}</div> : null}
        </div>
      </div>
    </main>
  )
}

/** La franja de Rutina Club: logo, la idea de la marca y el check dibujándose. */
function PlatformBand() {
  return (
    <aside className="franja-plataforma relative isolate flex min-h-[19rem] flex-col overflow-hidden bg-(--franja) px-5 pt-6 pb-14 text-(--franja-tinta) sm:px-8 lg:min-h-svh lg:px-14 lg:pt-12 lg:pb-14">
      <RutinaClubLogo tone="sobre-color" className="h-7 self-start lg:h-8" />
      <div className="mt-auto flex max-w-[30rem] flex-col gap-3 pt-10 lg:gap-5">
        <p className="font-extrabold font-marca text-[2.4375rem] leading-[1.05] tracking-[-0.035em] lg:text-[3.8125rem]">
          Cada rutina, cumplida.
        </p>
        <p className="max-w-[15rem] font-bold text-[1.0625rem] leading-normal sm:max-w-[24rem] lg:text-lg">
          Tu equipo arma los planes en la app. Tus clientes los cumplen y tú lo ves aquí.
        </p>
      </div>
      <BigCheck />
    </aside>
  )
}

/** El tramo del check en grande, a sangre por la derecha, con el trazo redondo de la marca. */
function BigCheck() {
  return (
    <svg
      aria-hidden="true"
      viewBox="13 4.5 34 37"
      className="-z-10 pointer-events-none absolute -right-5 bottom-12 h-36 text-(--franja-tinta) sm:h-48 lg:top-[9%] lg:-right-24 lg:bottom-auto lg:h-[30rem]"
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
  )
}

/** La franja del gym que invita, con su color; Rutina Club firma abajo en una tinta. */
function GymBand({ children }: { children: React.ReactNode }) {
  return (
    <aside className="franja-gym relative flex min-h-[19rem] flex-col bg-(--franja) px-5 pt-8 pb-14 text-(--franja-tinta) sm:px-8 lg:min-h-svh lg:px-14 lg:py-12">
      <div className="flex flex-1 flex-col items-center justify-center">{children}</div>
      <p className="mt-6 flex items-center justify-center gap-1.5 font-semibold text-sm lg:justify-start">
        con
        <RutinaClubLogo tone="una-tinta" className="h-4" />
      </p>
    </aside>
  )
}
