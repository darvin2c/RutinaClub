import { type Db, memberships, orgs } from "@easygym/db"
import { desc, eq } from "drizzle-orm"
import type { Config } from "../config"
import { logoUrl } from "../lib/serialize"
import { type MailBrand, rutinaClubBrand } from "./templates"

export function orgMailBrand(org: typeof orgs.$inferSelect, config: Config): MailBrand {
  return { name: org.name, color: org.brandColor, logoUrl: org.logoKey ? logoUrl(config, org.logoKey) : null }
}

/** Marca para los correos de cuenta: la de la organización más reciente de la persona, o la de Rutina Club. */
export async function brandForUser(db: Db, config: Config, userId: string): Promise<MailBrand> {
  const [row] = await db
    .select({ org: orgs })
    .from(memberships)
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(eq(memberships.userId, userId))
    .orderBy(desc(memberships.createdAt))
    .limit(1)
  return row ? orgMailBrand(row.org, config) : rutinaClubBrand(config.webOrigin)
}
