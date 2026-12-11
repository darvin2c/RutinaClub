import { isoInZone, type orgs } from "@easygym/db"
import { brandPalette } from "@easygym/shared"
import type { Brand, Org, Person } from "@easygym/shared/api-types"
import type { Config } from "../config"

type OrgRow = typeof orgs.$inferSelect

export const fileUrl = (config: Config, key: string) => `${config.publicUrl}/api/files/${encodeURIComponent(key)}`
export const logoUrl = (config: Config, key: string) =>
  `${config.publicUrl}/api/public/logos/${encodeURIComponent(key)}`

export function brandOf(org: OrgRow, config: Config): Brand {
  const palette = brandPalette(org.brandColor)
  const pick = (t: typeof palette.light) => ({
    primary: t.primary,
    fill: t.fill,
    fillForeground: t.fillForeground,
    fillHover: t.fillHover,
    soft: t.soft,
    softForeground: t.softForeground,
  })
  return {
    color: org.brandColor,
    appTheme: org.appTheme,
    logoUrl: org.logoKey ? logoUrl(config, org.logoKey) : null,
    palette: pick(palette.light),
    paletteDark: pick(palette.dark),
  }
}

export function orgOut(org: OrgRow, config: Config): Org {
  return {
    id: org.id,
    name: org.name,
    kind: org.kind,
    timezone: org.timezone,
    staffSeesAllClients: org.staffSeesAllClients,
    dailyPhotoLimit: org.dailyPhotoLimit,
    brand: brandOf(org, config),
    district: org.district,
    catalogEnabled: org.catalogEnabled,
    autoApproveEquipmentSwaps: org.autoApproveEquipmentSwaps,
  }
}

export function personOut(u: {
  id: string
  name: string
  email: string
  phone: string | null
  image: string | null
}): Person {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone ?? null, image: u.image ?? null }
}

/** Instante en ISO con la zona de la organización. */
export const iso = (date: Date | null | undefined, tz: string) => (date ? isoInZone(date, tz) : null)

export const round1 = (n: number) => Math.round(n * 10) / 10
