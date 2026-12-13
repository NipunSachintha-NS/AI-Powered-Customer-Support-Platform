import type { Role } from "@/types/auth"
import type { TicketCategory, TicketPriority, TicketStatus } from "@/types/api"

export const statusLabels: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_ON_CUSTOMER: "Waiting on customer",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
}

export const priorityLabels: Record<TicketPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
}

export const categoryLabels: Record<TicketCategory, string> = {
  BILLING: "Billing",
  ACCOUNT: "Account",
  TECHNICAL: "Technical",
  SHIPPING: "Shipping",
  FEEDBACK: "Feedback",
  OTHER: "Other",
}

export const roleLabels: Record<Role, string> = {
  ADMIN: "Admin",
  MANAGER: "Manager",
  AGENT: "Agent",
  CUSTOMER: "Customer",
}

export const isStaff = (role: Role) => role !== "CUSTOMER"
export const isManager = (role: Role) => role === "ADMIN" || role === "MANAGER"

interface Named {
  firstName: string
  lastName: string
}

export const fullName = (person: Named) => `${person.firstName} ${person.lastName}`

export const initials = (person: Named) =>
  `${person.firstName.charAt(0)}${person.lastName.charAt(0)}`.toUpperCase()

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" })
const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
]

/** "3 minutes ago", "yesterday", "just now". */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  }
  return "just now"
}

const dateTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" })

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))

/** Builds "?a=1&b=2", skipping empty values. */
export function toQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value))
  }
  const query = search.toString()
  return query ? `?${query}` : ""
}
