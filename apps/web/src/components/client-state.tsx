import { Pill } from "@/components/page"
import type { ClientRow } from "@/lib/api-types"
import { CLIENT_STATE_LABEL, clientState, formatDate } from "@/lib/format"

const TONE = { active: "success", expiring: "warning", ending: "warning", inactive: "neutral" } as const

export function ClientStatePill({ client }: { client: Pick<ClientRow, "status" | "endsAt" | "membershipEndsAt"> }) {
  const state = clientState(client)
  const title =
    state === "ending" && client.endsAt
      ? `Activo hasta el ${formatDate(client.endsAt)}`
      : state === "expiring" && client.membershipEndsAt
        ? `Membresía vence el ${formatDate(client.membershipEndsAt)}`
        : undefined
  return (
    <Pill tone={TONE[state]}>
      <span title={title}>{CLIENT_STATE_LABEL[state]}</span>
    </Pill>
  )
}
