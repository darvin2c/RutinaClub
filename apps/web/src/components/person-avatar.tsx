import { useState } from "react"
import { fileUrl } from "@/lib/api"
import { initials } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * Avatar de una persona: su foto de perfil (`Person.image`, `/api/avatars/…`) sobre sus iniciales en gris.
 * Las iniciales se ven mientras la foto carga y si no hay foto o falla (404, sin acceso, sin red). La foto va
 * con la cookie de sesión: es un `<img>` del mismo sitio, como las demás fotos de la API.
 */
export function PersonAvatar({ name, image, className }: { name: string; image?: string | null; className?: string }) {
  const src = fileUrl(image)
  return (
    <span
      aria-hidden
      data-slot="person-avatar"
      className={cn(
        "relative flex size-8 shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-secondary font-bold text-muted-foreground text-xs uppercase",
        className,
      )}
    >
      {initials(name)}
      {/* `key`: con otra foto se vuelve a intentar aunque la anterior haya fallado. */}
      {src ? <AvatarPhoto key={src} src={src} /> : null}
    </span>
  )
}

function AvatarPhoto({ src }: { src: string }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  if (state === "error") return null
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      data-state={state}
      onLoad={() => setState("ready")}
      onError={() => setState("error")}
      className={cn(
        "absolute inset-0 size-full rounded-full object-cover transition-opacity duration-150",
        state === "ready" ? "opacity-100" : "opacity-0",
      )}
    />
  )
}
