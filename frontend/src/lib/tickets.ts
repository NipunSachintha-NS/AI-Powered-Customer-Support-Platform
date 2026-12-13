import { categoryLabels, fullName, priorityLabels, statusLabels } from "@/lib/format"
import type { TicketCategory, TicketEvent, TicketPriority, TicketStatus } from "@/types/api"

/** Same rules as the API (backend/src/tickets/ticket-status.ts), used to offer only valid moves. */
export const statusTransitions: Record<TicketStatus, TicketStatus[]> = {
  OPEN: ["IN_PROGRESS", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"],
  IN_PROGRESS: ["OPEN", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"],
  WAITING_ON_CUSTOMER: ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"],
  RESOLVED: ["OPEN", "IN_PROGRESS", "CLOSED"],
  CLOSED: ["OPEN"],
}

const status = (value: string | null) => (value ? statusLabels[value as TicketStatus] : "none")
const priority = (value: string | null) => (value ? priorityLabels[value as TicketPriority] : "none")
const category = (value: string | null) => (value ? categoryLabels[value as TicketCategory] : "none")

/** "changed status from Open to Resolved", for the activity list. */
export function describeEvent(event: TicketEvent): string {
  const { fromValue: from, toValue: to } = event
  switch (event.type) {
    case "CREATED":
      return "opened the ticket"
    case "STATUS_CHANGED":
      return `changed status from ${status(from)} to ${status(to)}`
    case "PRIORITY_CHANGED":
      return `changed priority from ${priority(from)} to ${priority(to)}`
    case "ASSIGNEE_CHANGED":
      if (!to) return `unassigned ${from}`
      return from ? `reassigned from ${from} to ${to}` : `assigned the ticket to ${to}`
    case "TEAM_CHANGED":
      if (!to) return `removed the ticket from ${from}`
      return from ? `moved the ticket from ${from} to ${to}` : `moved the ticket to ${to}`
    case "CATEGORY_CHANGED":
      return `changed category from ${category(from)} to ${category(to)}`
    case "TRIAGED":
      return "triaged the ticket"
  }
}

export const actorName = (event: TicketEvent) =>
  event.type === "TRIAGED" ? "ResolveAI" : event.actor ? fullName(event.actor) : "Someone"
