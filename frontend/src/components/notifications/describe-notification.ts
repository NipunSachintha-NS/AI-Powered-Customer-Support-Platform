import { statusLabels } from "@/lib/format"
import type { AppNotification } from "@/types/api"

/** "Grace Hopper replied on #12", "ResolveAI routed #12 to Billing". */
export function describeNotification({ type, data }: AppNotification): string {
  const who = data.actorName ?? "ResolveAI"
  const ticket = `#${data.ticketNumber}`
  switch (type) {
    case "TICKET_ASSIGNED":
      return `${who} assigned ${ticket} to you`
    case "TICKET_ROUTED":
      return `${who} routed ${ticket} to ${data.teamName ?? "your team"}`
    case "TICKET_REPLY":
      return `${who} replied on ${ticket}`
    case "TICKET_NOTE":
      return `${who} left an internal note on ${ticket}`
    case "TICKET_STATUS_CHANGED":
      return data.status === "CLOSED"
        ? `${who} closed ${ticket}`
        : data.status
          ? `${who} marked ${ticket} ${statusLabels[data.status].toLowerCase()}`
          : `${who} updated ${ticket}`
  }
}
