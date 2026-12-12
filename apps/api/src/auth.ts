import { type Db, schema } from "@easygym/db"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { bearer } from "better-auth/plugins"
import type { Config } from "./config"
import { brandForUser } from "./mail/brand"
import { resetPasswordMail, verifyEmailMail } from "./mail/templates"
import type { Mail, Mailer } from "./mailer"
import { anonymizeBeforeDelete, OWNS_ORGS_MESSAGE, ownedOrgs } from "./services/accounts"
import type { Storage } from "./storage"

/** Enlace que va en el correo de restablecer contraseña: abre la página del panel con el token. */
export const resetPasswordLink = (config: Config, token: string) =>
  `${config.webOrigin}/restablecer?token=${encodeURIComponent(token)}`

/** Enlace de verificación: lo atiende la API y luego vuelve al panel (`/correo-verificado`). */
export const verifyEmailLink = (config: Config, token: string) =>
  `${config.publicUrl}/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent(
    `${config.webOrigin}/correo-verificado`,
  )}`

export function createAuth(
  db: Db,
  config: Config,
  mailer: Mailer,
  extra: { storage: Storage; log: (message: string) => void },
) {
  // better-auth manda estos correos después de responder: si el SMTP falla, que quede en el log y nada más
  // (una promesa rechazada ahí tumbaría el proceso). Restablecer responde igual exista o no la cuenta, y la
  // verificación se vuelve a pedir desde la app o el panel.
  const sendQuietly = async (mail: Mail) => {
    try {
      await mailer.send(mail)
    } catch (err) {
      extra.log(`Correo «${mail.subject}» a ${mail.to} no salió: ${(err as Error).message}`)
    }
  }
  return betterAuth({
    appName: "Rutina Club",
    baseURL: config.publicUrl,
    basePath: "/api/auth",
    secret: config.authSecret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        const brand = await brandForUser(db, config, user.id)
        await sendQuietly(
          resetPasswordMail({ to: user.email, name: user.name, brand, link: resetPasswordLink(config, token) }),
        )
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user, token }) => {
        const brand = await brandForUser(db, config, user.id)
        await sendQuietly(
          verifyEmailMail({ to: user.email, name: user.name, brand, link: verifyEmailLink(config, token) }),
        )
      },
    },
    user: {
      additionalFields: {
        phone: { type: "string", required: false, input: false },
        deletedAt: { type: "date", required: false, input: false },
      },
      // Eliminar cuenta (requisito de Google Play): `POST /api/auth/delete-user` con `{ password }`
      // (o sesión de menos de 1 día). El historial queda anónimo en cada organización.
      deleteUser: {
        enabled: true,
        beforeDelete: async (u) => {
          const owned = await ownedOrgs(db, u.id)
          if (owned.length)
            throw new APIError("CONFLICT", { code: "OWNS_ORGANIZATIONS", message: OWNS_ORGS_MESSAGE, orgs: owned })
          await anonymizeBeforeDelete(db, extra.storage, u, extra.log)
        },
      },
    },
    // Límite propio por correo e IP en `routes/auth.ts` (con mensajes en español).
    rateLimit: { enabled: false },
    trustedOrigins: [config.webOrigin],
    plugins: [bearer()],
    telemetry: { enabled: false },
  })
}

export type Auth = ReturnType<typeof createAuth>
