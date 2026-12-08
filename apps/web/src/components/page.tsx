import { Link } from "@tanstack/react-router"
import { AlertCircleIcon, LockIcon, type LucideIcon } from "lucide-react"
import * as React from "react"
import { NotificationsBell } from "@/components/notifications-bell"
import { Button, buttonVariants } from "@/components/ui/button"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError, errorMessage } from "@/lib/api"
import { cn } from "@/lib/utils"

/** Contenido de página sobre el lienzo: `p-4 sm:p-6` (sallca). */
export function PageShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-5 p-4 duration-200 animate-in fade-in-0 sm:p-6", className)}>
      {children}
    </div>
  )
}

/** Encabezado: h1 17 px (24 px desde md), subtítulo gris en su fila, acción principal a la derecha. */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <header className="flex flex-col gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger className="-ml-2 size-10 md:hidden [&_svg]:size-5!" aria-label="Abrir menú" />
        <h1 className="min-w-0 flex-1 truncate font-bold text-[17px] text-foreground tracking-tight md:text-2xl">
          {title}
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          <NotificationsBell />
          {actions}
        </div>
      </div>
      {subtitle ? <div className="text-muted-foreground text-sm">{subtitle}</div> : null}
    </header>
  )
}

export function Panel({
  title,
  action,
  children,
  className,
}: {
  title?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4", className)}>
      {title || action ? (
        <div className="flex items-center justify-between gap-2">
          {title ? <h2 className="font-bold text-[15px]">{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function LoadingRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-busy="true">
      <span className="sr-only">Cargando…</span>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: filas de carga sin identidad
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )
}

export function ErrorState({
  error,
  onRetry,
  hint,
  action,
}: {
  error: unknown
  onRetry?: () => void
  /** Explicación extra bajo el mensaje. */
  hint?: React.ReactNode
  /** Salida para cuando reintentar no sirve (no existe o sin permiso). */
  action?: React.ReactNode
}) {
  // Reintentar no cambia un "no existe" ni un "sin permiso".
  const final = error instanceof ApiError && (error.status === 403 || error.status === 404)
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-xl border border-danger/20 bg-danger-soft p-4 text-danger text-sm"
    >
      <span className="flex items-center gap-2 font-semibold">
        <AlertCircleIcon className="size-4" aria-hidden />
        {errorMessage(error)}
      </span>
      {hint ? <p className="text-danger/90">{hint}</p> : null}
      {action}
      {onRetry && !final ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Reintentar
        </Button>
      ) : null}
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card px-4 py-10 text-center",
        className,
      )}
    >
      {Icon ? (
        <span className="mb-1 flex size-10 items-center justify-center rounded-lg bg-muted">
          <Icon className="size-5 text-muted-foreground" aria-hidden />
        </span>
      ) : null}
      <p className="font-semibold text-sm">{title}</p>
      {description ? <p className="max-w-sm text-muted-foreground text-sm">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}

/** Cuadro de iniciales en gris (los nombres van en tinta, nunca con color de marca). */
export function Initials({ name, className }: { name: string; className?: string }) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const text = words.length > 1 ? `${words[0]?.[0]}${words[1]?.[0]}` : (words[0] ?? "?").slice(0, 2)
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary font-bold text-muted-foreground text-xs uppercase",
        className,
      )}
    >
      {text}
    </span>
  )
}

const PILL = {
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-secondary text-muted-foreground",
} as const

export function Pill({
  tone,
  children,
  className,
}: {
  tone: keyof typeof PILL
  children: React.ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-lg px-2 py-0.5 font-bold text-xs",
        PILL[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

/** Barra de datos en #0891b2 (no la marca). */
export function DataBar({ value, label }: { value: number | null; label?: string }) {
  if (value === null) return <span className="text-muted-foreground text-sm">—</span>
  const pct = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <span className="flex items-center gap-2">
      {/* biome-ignore lint/a11y/useSemanticElements: <meter> nativo no se deja pintar igual en todos los navegadores */}
      <span
        className="h-1.5 flex-1 rounded-full bg-secondary"
        role="meter"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <span className="block h-1.5 rounded-full bg-series-1" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-9 text-right font-semibold text-[13px] tabular-nums">{pct}%</span>
    </span>
  )
}

/** Para quien entra a una sección que su rol no ve. */
export function Forbidden() {
  return (
    <PageShell>
      <PageHeader title="Sin acceso" />
      <EmptyState
        icon={LockIcon}
        title="Esta sección es para el dueño y los administradores."
        description="Si necesitas cambiar algo aquí, pídeselo a alguno de ellos."
        action={
          <Link to="/" className={buttonVariants({ variant: "outline" })}>
            Ir al inicio
          </Link>
        }
      />
    </PageShell>
  )
}

/** Una tecla, para los textos de atajos. */
export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border bg-muted px-1 font-sans font-semibold text-[11px] text-foreground">
      {children}
    </kbd>
  )
}

/**
 * Fin de una lista por páginas: carga lo siguiente sola al acercarse (y con el botón, para
 * teclado o si el navegador no avisa).
 */
export function LoadMore({
  hasMore,
  loading,
  onMore,
  label = "Mostrar más",
}: {
  hasMore: boolean
  loading: boolean
  onMore: () => void
  label?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const more = React.useRef(onMore)
  more.current = onMore
  React.useEffect(() => {
    const el = ref.current
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) more.current()
      },
      { rootMargin: "400px" },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore])
  if (!hasMore) return null
  return (
    <div ref={ref} className="flex justify-center py-2">
      <Button variant="outline" onClick={onMore} disabled={loading}>
        {loading ? "Cargando…" : label}
      </Button>
    </div>
  )
}
