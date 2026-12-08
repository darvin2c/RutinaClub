import type { AnyFieldApi } from "@tanstack/react-form"
import type * as React from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

/** El primer error del campo, como texto (zod vía Standard Schema o un texto propio). */
export function fieldError(field: AnyFieldApi): string | null {
  if (!field.state.meta.isTouched && field.form.state.submissionAttempts === 0) return null
  const first = field.state.meta.errors[0] as unknown
  if (!first) return null
  if (typeof first === "string") return first
  if (typeof first === "object" && first && "message" in first) return String((first as { message: unknown }).message)
  return null
}

export function FieldShell({
  field,
  label,
  hint,
  children,
  className,
}: {
  field: AnyFieldApi
  label: string
  hint?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  const error = fieldError(field)
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={field.name} className="font-semibold">
        {label}
      </Label>
      {children}
      {error ? (
        <p id={`${field.name}-error`} className="text-danger text-xs" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  )
}

export function TextField({
  field,
  label,
  hint,
  className,
  ...props
}: {
  field: AnyFieldApi
  label: string
  hint?: React.ReactNode
  className?: string
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "onBlur" | "name" | "id">) {
  const error = fieldError(field)
  return (
    <FieldShell field={field} label={label} hint={hint} className={className}>
      <Input
        id={field.name}
        name={field.name}
        value={(field.state.value as string | number | undefined) ?? ""}
        onChange={(e) => field.handleChange(props.type === "number" ? e.target.valueAsNumber : e.target.value)}
        onBlur={field.handleBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${field.name}-error` : undefined}
        {...props}
      />
    </FieldShell>
  )
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-danger text-sm">
      {message}
    </p>
  )
}
