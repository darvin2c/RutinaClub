import { useEffect, useState } from "react"

export type ThemeChoice = "system" | "light" | "dark"

const KEY = "easygym.theme"
const listeners = new Set<(t: ThemeChoice) => void>()

export const THEME_LABEL: Record<ThemeChoice, string> = { system: "Como el sistema", light: "Claro", dark: "Oscuro" }

export function storedTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY)
    return v === "light" || v === "dark" ? v : "system"
  } catch {
    return "system"
  }
}

function systemDark() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches === true
}

/** Pone o quita `.dark` en `<html>` (y el color de la barra del navegador). */
export function applyTheme(choice: ThemeChoice = storedTheme()) {
  if (typeof document === "undefined") return
  const dark = choice === "dark" || (choice === "system" && systemDark())
  const root = document.documentElement
  root.classList.toggle("dark", dark)
  root.dataset.tema = dark ? "oscuro" : "claro"
  root.style.colorScheme = dark ? "dark" : "light"
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111111" : "#f8f8f8")
}

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, choice)
  } catch {
    // sin almacenamiento: vale solo para esta pestaña
  }
  applyTheme(choice)
  for (const l of listeners) l(choice)
}

/** Sigue al sistema cuando la persona eligió "Como el sistema". */
export function watchSystemTheme() {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)")
  const onChange = () => {
    if (storedTheme() === "system") applyTheme("system")
  }
  mq?.addEventListener("change", onChange)
  return () => mq?.removeEventListener("change", onChange)
}

export function useTheme() {
  const [theme, set] = useState<ThemeChoice>(storedTheme)
  useEffect(() => {
    listeners.add(set)
    return () => {
      listeners.delete(set)
    }
  }, [])
  return [theme, setTheme] as const
}
