import type { ApiErrorBody } from "./api-types"

export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8787").replace(/\/$/, "")

/** La organización activa: va en `X-Org-Id` en cada pedido 🏢. La pone `OrgProvider`. */
let activeOrgId: string | null = null
export function setActiveOrgId(id: string | null) {
  activeOrgId = id
}
export function getActiveOrgId() {
  return activeOrgId
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = "ApiError"
  }
}

/** Una ruta de archivo de la API (`/api/files/…`) a URL completa; las absolutas quedan igual. */
export function fileUrl(path: string | null | undefined): string | null {
  if (!path) return null
  if (/^(https?:|data:|blob:)/.test(path)) return path
  return `${API_URL}${path.startsWith("/") ? "" : "/"}${path}`
}

type Options = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  body?: unknown
  query?: Record<string, string | number | boolean | null | undefined>
  /** false: sin `X-Org-Id` (rutas de cuenta y públicas). */
  org?: boolean
  signal?: AbortSignal
}

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  return (await request<T>(path, options)).data
}

/** Una página de una lista larga: la API manda `X-Next-Cursor` si hay más (se pide con `?cursor=`). */
export type Page<T> = { items: T[]; nextCursor: string | null; total?: number }

export async function apiPage<T>(path: string, options: Options = {}): Promise<Page<T>> {
  const { data, headers } = await request<T[]>(path, options)
  const total = headers.get("X-Total-Count")
  return {
    items: data ?? [],
    nextCursor: headers.get("X-Next-Cursor") || null,
    ...(total !== null && total !== "" ? { total: Number(total) } : {}),
  }
}

async function request<T>(
  path: string,
  { method = "GET", body, query, org = true, signal }: Options = {},
): Promise<{ data: T; headers: Headers }> {
  const url = new URL(`${API_URL}${path}`)
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v))
  }
  const headers: Record<string, string> = { Accept: "application/json" }
  if (org && activeOrgId) headers["X-Org-Id"] = activeOrgId
  let payload: BodyInit | undefined
  if (body instanceof FormData) payload = body
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json"
    payload = JSON.stringify(body)
  }
  let res: Response
  try {
    res = await fetch(url, { method, headers, body: payload, credentials: "include", signal })
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e
    throw new ApiError(0, "network", "No se pudo conectar con el servidor. Revisa tu conexión.")
  }
  if (res.status === 204) return { data: undefined as T, headers: res.headers }
  const text = await res.text()
  const data = text ? safeJson(text) : undefined
  if (!res.ok) {
    const err = (data as ApiErrorBody | undefined)?.error
    throw new ApiError(res.status, err?.code ?? "error", err?.message ?? defaultMessage(res.status), err?.details)
  }
  return { data: data as T, headers: res.headers }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function defaultMessage(status: number) {
  if (status === 401) return "Tu sesión terminó. Vuelve a entrar."
  if (status === 403) return "No tienes permiso para esto."
  if (status === 404) return "No se encontró."
  if (status === 413) return "El archivo pesa demasiado."
  if (status === 429) return "Llegaste al límite. Intenta más tarde."
  return "Algo salió mal. Intenta de nuevo."
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof Error && e.message) return e.message
  return "Algo salió mal. Intenta de nuevo."
}
