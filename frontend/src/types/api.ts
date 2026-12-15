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
  | "CATEGORY_CHANGED"
  /** AI triage ran; the actor is null */
  | "TRIAGED"
export type TicketCategory = "BILLING" | "ACCOUNT" | "TECHNICAL" | "SHIPPING" | "FEEDBACK" | "OTHER"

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
  /** Staff only: null for customers, and until triage or staff set it */
  category: TicketCategory | null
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
  /** Staff only */
  triage: TicketTriage | null
  events: TicketEvent[]
}

/** What AI triage suggested for a new ticket. "applied": it filled a field nobody had set. */
export interface TicketTriage {
  category: TicketCategory
  priority: TicketPriority
  team: { id: string; name: string } | null
  summary: string
  reason: string
  appliedCategory: boolean
  appliedPriority: boolean
  appliedTeam: boolean
  createdAt: string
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

/** AI summary of one ticket's conversation, for staff. TicketSummary above is counts. */
export interface ConversationSummary {
  summary: {
    situation: string
    progress: string[]
    nextStep: string
    createdAt: string
  } | null
  /** Messages written after the summary: above 0, it's out of date */
  newMessages: number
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

export type ArticleStatus = "DRAFT" | "PUBLISHED"
/** Whether search and AI answers use the article's current text. Staff only. */
export type IndexState = "INDEXED" | "PENDING" | "FAILED"

export interface Article {
  id: string
  title: string
  /** Markdown */
  body: string
  status: ArticleStatus
  /** Sent back with every edit: a stale one is rejected with 409. */
  version: number
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  author: Person | null
  /** Staff only; null for drafts. */
  indexState?: IndexState | null
}

export type ArticleListItem = Omit<Article, "body"> & { excerpt: string }

export interface KnowledgeHit {
  articleId: string
  title: string
  /** "Article title › Section" */
  heading: string
  snippet: string
  score: number
  matchedBy: ("keyword" | "semantic")[]
}

export interface KnowledgeSearchResult {
  /** keyword: AI is off or unavailable, so only exact words matched */
  mode: "hybrid" | "keyword"
  hits: KnowledgeHit[]
}

/** How the help center assistant's answer ended. answered=false: the articles don't cover it. */
export interface HelpAnswer {
  answered: boolean
  sources: { articleId: string; title: string; heading: string }[]
  searchMode: "hybrid" | "keyword"
}

/** The answer while it's written: any number of deltas, then one done. */
export type HelpAnswerEvent = { type: "delta"; text: string } | ({ type: "done" } & HelpAnswer)

export interface ReplySuggestion {
  reply: string
  /** false: the knowledge base doesn't cover it, so the draft is a holding reply */
  answered: boolean
  sources: { articleId: string; title: string; heading: string }[]
  searchMode: "hybrid" | "keyword"
}

export type AuditAction =
  | "ORGANIZATION_CREATED"
  | "LOGIN_SUCCEEDED"
  | "LOGIN_FAILED"
  | "SESSION_REUSE_DETECTED"
  | "PASSWORD_CHANGED"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_ROLE_CHANGED"
  | "USER_DEACTIVATED"
  | "USER_REACTIVATED"
  | "TEAM_CREATED"
  | "TEAM_UPDATED"
  | "TEAM_DELETED"
  | "TEAM_MEMBER_ADDED"
  | "TEAM_MEMBER_REMOVED"
  | "ARTICLE_PUBLISHED"
  | "ARTICLE_UPDATED"
  | "ARTICLE_UNPUBLISHED"
  | "ARTICLE_DELETED"

export type AuditTargetType = "ORGANIZATION" | "USER" | "TEAM" | "ARTICLE"

/** One audit log entry. Names, emails and labels are snapshots from when it happened. */
export interface AuditLogEntry {
  id: string
  action: AuditAction
  /** null: the system, or a failed sign-in */
  actor: { id: string; name: string | null; email: string | null } | null
  target: { type: AuditTargetType; id: string; label: string | null } | null
  metadata: Record<string, unknown> | null
  ipAddress: string | null
  userAgent: string | null
  createdAt: string
}

export type NotificationType =
  | "TICKET_ASSIGNED"
  | "TICKET_ROUTED"
  | "TICKET_REPLY"
  | "TICKET_NOTE"
  | "TICKET_STATUS_CHANGED"

/** A notification, with what it showed when it was sent. */
export interface AppNotification {
  id: string
  type: NotificationType
  ticketId: string
  data: {
    ticketNumber: number
    subject: string
    /** null: ResolveAI (AI triage) */
    actorName: string | null
    excerpt?: string
    status?: TicketStatus
    teamName?: string
  }
  readAt: string | null
  createdAt: string
}
