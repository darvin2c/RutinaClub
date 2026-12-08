import { useCallback, useEffect, useMemo, useRef, useState } from "react"

const PREFIX = "easygym.borrador."

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as { v: T }).v : null
  } catch {
    return null
  }
}

/**
 * Estado de un editor que no se pierde: se guarda como borrador en este navegador mientras
 * tenga cambios, y se recupera al volver. `key` null = sin borrador (solo memoria).
 */
export function useDraft<T>(key: string | null, initial: () => T) {
  const first = useMemo(() => initial(), [initial])
  const baseline = useMemo(() => JSON.stringify(first), [first])
  const [restored, setRestored] = useState(() => key !== null && read<T>(key) !== null)
  const [draft, setDraft] = useState<T>(() => (key ? (read<T>(key) ?? first) : first))
  const dirty = JSON.stringify(draft) !== baseline
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  useEffect(() => {
    if (!key) return
    const t = setTimeout(() => {
      try {
        if (dirty) localStorage.setItem(PREFIX + key, JSON.stringify({ v: draft, at: Date.now() }))
        else localStorage.removeItem(PREFIX + key)
      } catch {
        // sin espacio o en privado: sigue en memoria
      }
    }, 250)
    return () => clearTimeout(t)
  }, [key, draft, dirty])

  /** Tras guardar: ya no hay cambios pendientes (y no se pregunta al salir). */
  const clear = useCallback(() => {
    dirtyRef.current = false
    setRestored(false)
    if (key) localStorage.removeItem(PREFIX + key)
  }, [key])

  /** Vuelve a lo guardado. */
  const discard = useCallback(() => {
    clear()
    setDraft(first)
  }, [clear, first])

  return { draft, setDraft, dirty, dirtyRef, restored, clear, discard }
}
