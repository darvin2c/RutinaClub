import { createSign } from "node:crypto"
import { readFileSync } from "node:fs"

export type PushMessage = { title: string; body: string; data: Record<string, string> }
export type PushResult = "sent" | "invalid_token" | "failed"

/** Envío de push a un dispositivo. */
export interface Pusher {
  /** false: no hay credenciales y el push solo se registra en el log. */
  readonly enabled: boolean
  send(token: string, message: PushMessage): Promise<PushResult>
}

/** Sin credenciales de FCM: el aviso queda en la bandeja y el push se escribe en el log. */
export class LogPusher implements Pusher {
  readonly enabled = false
  readonly sent: { token: string; message: PushMessage }[] = []
  constructor(private readonly log: (message: string) => void = console.log) {}
  async send(token: string, message: PushMessage): Promise<PushResult> {
    this.sent.push({ token, message })
    this.log(`[push sin FCM] ${token.slice(0, 12)}… · ${message.title}: ${message.body}`)
    return "sent"
  }
}

export type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string }

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url")

/** Firebase Cloud Messaging HTTP v1 con una cuenta de servicio (JWT RS256 → token OAuth). */
export class FcmPusher implements Pusher {
  readonly enabled = true
  private accessToken: { value: string; expiresAt: number } | null = null

  constructor(
    private readonly account: ServiceAccount,
    private readonly log: (message: string) => void = console.log,
    private readonly fetchFn: typeof fetch = globalThis.fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private tokenUri() {
    return this.account.token_uri || "https://oauth2.googleapis.com/token"
  }

  private async token(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > this.now() + 60_000) return this.accessToken.value
    const iat = Math.floor(this.now() / 1000)
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
    const claims = b64url(
      JSON.stringify({
        iss: this.account.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: this.tokenUri(),
        iat,
        exp: iat + 3600,
      }),
    )
    const signer = createSign("RSA-SHA256")
    signer.update(`${header}.${claims}`)
    const jwt = `${header}.${claims}.${b64url(signer.sign(this.account.private_key))}`
    const res = await this.fetchFn(this.tokenUri(), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`OAuth de FCM respondió ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const data = (await res.json()) as { access_token: string; expires_in?: number }
    this.accessToken = { value: data.access_token, expiresAt: this.now() + (data.expires_in ?? 3600) * 1000 }
    return data.access_token
  }

  async send(token: string, message: PushMessage): Promise<PushResult> {
    try {
      const res = await this.fetchFn(
        `https://fcm.googleapis.com/v1/projects/${this.account.project_id}/messages:send`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${await this.token()}`, "content-type": "application/json" },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: message.title, body: message.body },
              data: message.data,
              android: { priority: "HIGH", notification: { channel_id: "avisos" } },
              apns: { payload: { aps: { sound: "default" } } },
            },
          }),
          // Con tope: el hilo espera a los avisos en curso al marcar leído.
          signal: AbortSignal.timeout(10_000),
        },
      )
      if (res.ok) {
        const { name } = (await res.json().catch(() => ({}))) as { name?: string }
        this.log(`FCM envió ${token.slice(0, 12)}… · ${message.title}${name ? ` (${name.split("/").pop()})` : ""}`)
        return "sent"
      }
      const text = await res.text()
      // Token que ya no existe (app desinstalada o token rotado): se borra el dispositivo.
      if (res.status === 404 || /UNREGISTERED|registration token is not a valid/i.test(text)) return "invalid_token"
      if (res.status === 401) this.accessToken = null
      this.log(`FCM respondió ${res.status}: ${text.slice(0, 300)}`)
      return "failed"
    } catch (err) {
      this.log(`FCM falló: ${(err as Error).message}`)
      return "failed"
    }
  }
}

/** `FCM_SERVICE_ACCOUNT_JSON`: el JSON de la cuenta de servicio o la ruta al archivo. */
export function pusherFromEnv(log: (message: string) => void, env: NodeJS.ProcessEnv = process.env): Pusher {
  const raw = env.FCM_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) {
    log("Push: sin FCM_SERVICE_ACCOUNT_JSON, los avisos quedan en la bandeja y en el log.")
    return new LogPusher(log)
  }
  const account = JSON.parse(raw.startsWith("{") ? raw : readFileSync(raw, "utf8")) as ServiceAccount
  if (!account.project_id || !account.client_email || !account.private_key)
    throw new Error("FCM_SERVICE_ACCOUNT_JSON no tiene project_id, client_email y private_key.")
  log(`Push: FCM del proyecto ${account.project_id}.`)
  return new FcmPusher(account, log)
}
