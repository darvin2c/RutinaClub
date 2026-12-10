import { PauseIcon, PlayCircleIcon, PlayIcon, SnailIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { fileUrl } from "@/lib/api"
import type { Demo3d } from "@/lib/api-types"
import { label, MUSCLE_LABEL } from "@/lib/format"
import { cn } from "@/lib/utils"

const ANGLE_LABEL = { front: "Frente", side: "Lado" } as const

const prefersReducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

/**
 * Demostración del ejercicio con el avatar 3D: video en bucle, sin sonido, con el póster
 * mientras carga. Vista de frente o de lado, pausa y cámara lenta. Con "reducir movimiento"
 * empieza en pausa.
 */
export function ExerciseDemo({ demo, name, className }: { demo: Demo3d; name: string; className?: string }) {
  const angles = demo.angles.filter((a) => a.videoUrl)
  const [angleName, setAngleName] = useState(angles[0]?.name ?? "front")
  const angle = angles.find((a) => a.name === angleName) ?? angles[0]
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(() => !prefersReducedMotion())
  const [slow, setSlow] = useState(false)
  const [failed, setFailed] = useState(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: al cambiar de vista se vuelve a aplicar
  useEffect(() => {
    const el = video.current
    if (!el) return
    el.playbackRate = slow ? 0.5 : 1
    if (playing) el.play?.()?.catch(() => setPlaying(false))
    else el.pause?.()
  }, [playing, slow, angle?.name])

  if (!angle) return null
  const poster = fileUrl(angle.posterUrl) ?? undefined
  return (
    <figure className={cn("flex flex-col gap-2", className)}>
      <div className="relative overflow-hidden rounded-xl bg-muted">
        {failed ? (
          <img src={poster} alt={`${name}: demostración`} className="aspect-square w-full object-contain" />
        ) : (
          <video
            key={angle.name}
            ref={video}
            src={fileUrl(angle.videoUrl) ?? undefined}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay={playing}
            preload="metadata"
            onError={() => setFailed(true)}
            aria-label={`${name}: demostración ${ANGLE_LABEL[angle.name].toLowerCase()}`}
            className="aspect-square w-full object-contain"
          />
        )}
        {failed ? null : (
          <div className="absolute right-2 bottom-2 flex gap-1">
            <button
              type="button"
              onClick={() => setSlow((s) => !s)}
              aria-pressed={slow}
              aria-label="Cámara lenta"
              className={cn(
                "flex h-8 items-center gap-1 rounded-full px-2.5 font-semibold text-xs backdrop-blur",
                slow ? "bg-foreground text-background" : "bg-background/80 text-foreground",
              )}
            >
              <SnailIcon className="size-3.5" aria-hidden />
              Lento
            </button>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? "Pausar" : "Reproducir"}
              className="flex size-8 items-center justify-center rounded-full bg-background/80 text-foreground backdrop-blur"
            >
              {playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
            </button>
          </div>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        {angles.length > 1 ? (
          <div role="radiogroup" aria-label="Vista" className="inline-flex rounded-full bg-muted p-0.5">
            {angles.map((a) => (
              // biome-ignore lint/a11y/useSemanticElements: botones de radio con el estilo de segmentos
              <button
                key={a.name}
                type="button"
                role="radio"
                aria-checked={a.name === angle.name}
                onClick={() => {
                  setFailed(false)
                  setAngleName(a.name)
                }}
                className={cn(
                  "h-7 rounded-full px-3 font-semibold text-xs",
                  a.name === angle.name ? "bg-background shadow-xs" : "text-muted-foreground",
                )}
              >
                {ANGLE_LABEL[a.name]}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        {demo.muscles.length ? (
          <span className="text-muted-foreground text-xs">
            Trabaja: {demo.muscles.map((m) => label(MUSCLE_LABEL, m)).join(", ")}
          </span>
        ) : null}
      </figcaption>
    </figure>
  )
}

/** Botón "ver cómo se hace" que abre la demostración (solo si el ejercicio la tiene). */
export function ExerciseDemoButton({ demo, name }: { demo: Demo3d | null | undefined; name: string }) {
  const [open, setOpen] = useState(false)
  if (!demo?.angles.length) return null
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Ver cómo se hace ${name}`}
        onClick={() => setOpen(true)}
      >
        <PlayCircleIcon />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
          </DialogHeader>
          {open ? <ExerciseDemo demo={demo} name={name} /> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Miniatura (póster de frente) para listas. */
export function ExerciseThumb({ demo, className }: { demo: Demo3d | null | undefined; className?: string }) {
  const poster = demo?.angles[0]?.posterUrl
  if (!poster) return null
  return (
    <img
      src={fileUrl(poster) ?? undefined}
      alt=""
      loading="lazy"
      className={cn("size-10 shrink-0 rounded-lg bg-muted object-cover", className)}
    />
  )
}
