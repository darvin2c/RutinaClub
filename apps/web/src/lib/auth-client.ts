import { createAuthClient } from "better-auth/react"
import { API_URL } from "./api"

/** Better Auth en `/api/auth/*` de la API, con cookie de sesión. */
export const authClient = createAuthClient({
  baseURL: API_URL,
  fetchOptions: { credentials: "include" },
})
