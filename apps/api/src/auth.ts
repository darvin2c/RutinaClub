import { type Db, schema } from "@easygym/db"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { bearer } from "better-auth/plugins"
import type { Config } from "./config"

export function createAuth(db: Db, config: Config) {
  return betterAuth({
    appName: "easyGym",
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
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    user: { additionalFields: { phone: { type: "string", required: false, input: false } } },
    trustedOrigins: [config.webOrigin],
    plugins: [bearer()],
    telemetry: { enabled: false },
  })
}

export type Auth = ReturnType<typeof createAuth>
