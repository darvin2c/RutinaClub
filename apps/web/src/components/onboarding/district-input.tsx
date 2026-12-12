import { DISTRICTS, districtKey } from "@easygym/shared/districts"
import { CheckIcon, MapPinIcon } from "lucide-react"
import { type KeyboardEvent, useId, useMemo, useState } from "react"
import { FieldShell, fieldError } from "@/components/form"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

const NAMES = Object.values(DISTRICTS).map((d) => d.name)
const CALLAO = new Set([
  "Callao",
  "Bellavista",
  "Carmen de la Legua-Reynoso",
  "La Perla",
  "La Punta",
  "Mi Perú",
  "Ventanilla",
])

/** «Lima» o «Callao»: la provincia del distrito (para la lista y la confirmación). */
export const provinceOf = (name: string) => (CALLAO.has(name) ? "Callao" : "Lima")

/** Sin tildes ni mayúsculas, para comparar lo que escribe la persona con los nombres. */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()

/**
 * Los distritos que calzan con lo escrito: primero los que empiezan así, luego los que lo contienen en otra palabra,
 * y el de un alias («surco», «sjl»). Como mucho `limit`.
 */
export function districtSuggestions(text: string, limit = 6): string[] {
  const q = fold(text)
  if (!q) return []
  const starts: string[] = []
  const words: string[] = []
  for (const name of NAMES) {
    const f = fold(name)
    if (f === q) continue
    if (f.startsWith(q)) starts.push(name)
    else if (f.split(/[\s-]+/).some((w) => w.startsWith(q))) words.push(name)
  }
  const key = districtKey(text)
  const alias = key ? DISTRICTS[key].name : null
  const out = [...(alias && fold(alias) !== q ? [alias] : []), ...starts, ...words]
  return [...new Set(out)].slice(0, limit)
}

/** El nombre del distrito de Lima que reconocemos en el texto; null si no es uno. */
export function recognizedDistrict(text: string): string | null {
  const key = districtKey(text)
  return key ? DISTRICTS[key].name : null
}

/**
 * Distrito con sugerencias de Lima y Callao (combobox de lista): flechas para moverse, Enter para elegir, Escape
 * para cerrar. Cualquier otro texto vale tal cual (otra ciudad).
 */
export function DistrictInput({
  id,
  value,
  onChange,
  onBlur,
  invalid,
  describedBy,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  invalid?: boolean
  describedBy?: string
}) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const options = useMemo(() => districtSuggestions(value), [value])
  const shown = open && options.length > 0

  function pick(name: string) {
    onChange(name)
    setOpen(false)
    setActive(-1)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (options.length ? (i + 1) % options.length : -1))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((i) => (options.length ? (i <= 0 ? options.length - 1 : i - 1) : -1))
    } else if (e.key === "Enter" && shown && active >= 0) {
      e.preventDefault()
      pick(options[active] as string)
    } else if (e.key === "Escape" && shown) {
      e.preventDefault()
      setOpen(false)
    }
  }

  return (
    <div className="relative">
      <MapPinIcon
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        id={id}
        name={id}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        placeholder="Ej. Miraflores"
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false)
          onBlur?.()
        }}
        onKeyDown={onKeyDown}
        className="pl-9"
      />
      <div
        id={listId}
        role="listbox"
        aria-label="Distritos de Lima"
        hidden={!shown}
        className="absolute inset-x-0 top-full z-30 mt-1.5 flex max-h-64 flex-col overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
      >
        {options.map((name, i) => (
          <div
            key={name}
            tabIndex={-1}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // Antes del blur del campo: si no, la lista se cierra sin elegir.
            onMouseDown={(e) => {
              e.preventDefault()
              pick(name)
            }}
            onMouseEnter={() => setActive(i)}
            className={cn(
              "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm",
              i === active && "bg-muted",
            )}
          >
            <span className="font-medium">{name}</span>
            <span className="text-muted-foreground text-xs">{provinceOf(name)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** El campo «Distrito» con su confirmación («Surco, Lima»), para el alta y para Ajustes. */
export function DistrictField({ field }: { field: Parameters<typeof fieldError>[0] }) {
  const error = fieldError(field)
  const value = field.state.value as string
  const known = recognizedDistrict(value)
  const hintId = useId()
  return (
    <FieldShell
      field={field}
      label="Distrito"
      hint={
        known ? (
          <span id={hintId} className="flex items-center gap-1 font-semibold text-success">
            <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden />
            {known}, {provinceOf(known)}
          </span>
        ) : (
          <span id={hintId}>Te ayuda a que te encuentren clientes cerca. Si no es de Lima, escríbelo igual.</span>
        )
      }
    >
      <DistrictInput
        id={field.name}
        value={value}
        onChange={(v) => field.handleChange(v)}
        onBlur={field.handleBlur}
        invalid={!!error}
        describedBy={error ? `${field.name}-error` : hintId}
      />
    </FieldShell>
  )
}
