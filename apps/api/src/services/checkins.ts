import { type checkins, user } from "@easygym/db"
import type { Checkin } from "@easygym/shared/api-types"
import { inArray } from "drizzle-orm"
import type { Deps } from "../deps"
import type { OrgRow } from "../lib/context"
import { fileUrl, iso } from "../lib/serialize"

type CheckinRow = typeof checkins.$inferSelect

export async function checkinOut(deps: Deps, org: OrgRow, rows: CheckinRow[]): Promise<Checkin[]> {
  const reviewerIds = [...new Set(rows.map((r) => r.reviewedBy).filter((x): x is string => !!x))]
  const reviewers = reviewerIds.length
    ? await deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, reviewerIds))
    : []
  const names = new Map(reviewers.map((r) => [r.id, r.name]))
  return rows.map((r) => ({
    id: r.id,
    clientId: r.clientId,
    date: r.date,
    weightKg: r.weightKg,
    bodyFatPct: r.bodyFatPct,
    measurements: r.measurements ?? {},
    photoUrls: (r.photoKeys ?? []).map((k) => fileUrl(deps.config, k)),
    note: r.note,
    review:
      r.reviewedAt && r.reviewComment !== null
        ? {
            comment: r.reviewComment,
            by: { id: r.reviewedBy ?? "", name: names.get(r.reviewedBy ?? "") ?? "" },
            at: iso(r.reviewedAt, org.timezone) as string,
          }
        : null,
  }))
}
