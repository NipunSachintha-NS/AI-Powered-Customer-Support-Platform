import type { Role } from "./auth"

/** Cursor-paginated list response. */
export interface Page<T> {
  data: T[]
  nextCursor: string | null
}

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_ON_CUSTOMER" | "RESOLVED" | "CLOSED"
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT"
export type TicketEventType =
  | "CREATED"
  | "STATUS_CHANGED"
  | "PRIORITY_CHANGED"
  | "ASSIGNEE_CHANGED"
  | "TEAM_CHANGED"

/** How other people appear on a ticket. */
export interface Person {
  id: string
  firstName: string
  lastName: string
  role: Role
}

export interface TicketListItem {
  id: string
  number: number
  subject: string
  status: TicketStatus
  priority: TicketPriority
  createdAt: string
  updatedAt: string
  customer: { id: string; firstName: string; lastName: string; email: string }
  assignee: Person | null
  team: { id: string; name: string } | null
}

export interface TicketEvent {
  id: string
  type: TicketEventType
  fromValue: string | null
  toValue: string | null
  createdAt: string
  actor: Person | null
}

export interface Ticket extends TicketListItem {
  description: string
  firstResponseAt: string | null
  resolvedAt: string | null
  closedAt: string | null
  events: TicketEvent[]
}

export interface TicketMessage {
  id: string
  body: string
  isInternal: boolean
  createdAt: string
  /** Null when the author's account was deleted. */
  author: Person | null
}

export interface TicketSummary {
  byStatus: Record<TicketStatus, number>
  assignedToMe: number
  unassigned: number
}

export interface Team {
  id: string
  name: string
  description: string | null
  createdAt: string
  updatedAt: string
  memberCount: number
}

export interface TeamMember {
  id: string
  email: string
  firstName: string
  lastName: string
  role: Role
  isActive: boolean
  joinedAt: string
}

export interface TeamDetail extends Team {
  members: TeamMember[]
}

/** A user as returned by the /users endpoints. */
export interface OrgUser {
  id: string
  email: string
  firstName: string
  lastName: string
  role: Role
  isActive: boolean
  createdAt: string
  updatedAt: string
}
