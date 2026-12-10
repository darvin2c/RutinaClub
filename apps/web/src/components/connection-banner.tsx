import { WifiOffIcon } from "lucide-react"
import { useEffect, useState } from "react"

/** Aviso fijo arriba cuando se cae la conexión. Lo que se guarde mientras tanto sale al volver (React Query). */
export function ConnectionBanner() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine))
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener("online", on)
    window.addEventListener("offline", off)
    return () => {
      window.removeEventListener("online", on)
      window.removeEventListener("offline", off)
    }
  }, [])
  if (online) return null
  return (
    <output className="fixed inset-x-0 top-0 z-[60] flex items-center justify-center gap-2 bg-foreground px-4 py-2 text-center font-semibold text-background text-sm">
      <WifiOffIcon className="size-4 shrink-0" aria-hidden />
      Sin conexión. Lo que guardes se enviará cuando vuelva.
    </output>
  )
}
