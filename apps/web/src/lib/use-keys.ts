import { type KeyboardEvent, type RefObject, useEffect, useRef } from "react"

function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))
}

/** "/" lleva al buscador (si no se está escribiendo en otro campo). */
export function useSlashToSearch(input: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return
      if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [input])
}

/**
 * Filas de tabla navegables con teclado: ↑ ↓ Inicio Fin para moverse, Enter para abrir.
 * Desde el buscador, ↓ entra a la primera fila.
 */
export function useRowKeys(count: number, open: (index: number) => void) {
  const body = useRef<HTMLTableSectionElement>(null)
  const rows = () => Array.from(body.current?.querySelectorAll<HTMLElement>("tr[data-row]") ?? [])
  const focus = (i: number) => rows()[Math.max(0, Math.min(count - 1, i))]?.focus()

  function rowProps(index: number) {
    return {
      "data-row": index,
      tabIndex: index === 0 ? 0 : -1,
      onClick: (e: { target: EventTarget }) => {
        if ((e.target as HTMLElement).closest("a,button,input,select")) return
        open(index)
      },
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (e.target !== e.currentTarget) return
        const keys: Record<string, () => void> = {
          ArrowDown: () => focus(index + 1),
          ArrowUp: () => focus(index - 1),
          Home: () => focus(0),
          End: () => focus(count - 1),
          Enter: () => open(index),
        }
        const run = keys[e.key]
        if (run) {
          e.preventDefault()
          run()
        }
      },
    }
  }

  /** Para el buscador: ↓ baja a la tabla. */
  function fromSearch(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && count > 0) {
      e.preventDefault()
      focus(0)
    }
  }

  return { body, rowProps, fromSearch }
}
