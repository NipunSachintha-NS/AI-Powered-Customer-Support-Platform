"use client"

import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { aiErrorMessage, api, ApiError } from "@/lib/api"
import { toQuery } from "@/lib/format"
import { fallbackPolling } from "@/lib/realtime-status"
import type { Role } from "@/types/auth"
import type {
  AppNotification,
  Article,
  ArticleListItem,
  AuditAction,
  AuditLogEntry,
  ArticleStatus,
  ConversationSummary,
  KnowledgeSearchResult,
  OrgUser,
  Page,
  Team,
  TeamDetail,
  Ticket,
  TicketCategory,
  TicketListItem,
  TicketMessage,
  TicketPriority,
  TicketStatus,
  TicketSummary,
} from "@/types/api"

/**
 * Query keys in one place so mutations can invalidate exactly what they change.
 * Invalidating ["tickets"] refreshes every ticket list, detail and summary.
 */
export const queryKeys = {
  tickets: ["tickets"] as const,
  ticketList: (filters: TicketFilters) => ["tickets", "list", filters] as const,
  ticket: (id: string) => ["tickets", "detail", id] as const,
  ticketMessages: (id: string) => ["tickets", "messages", id] as const,
  ticketSummary: ["tickets", "summary"] as const,
  conversationSummary: (id: string) => ["tickets", "conversation-summary", id] as const,
  teams: ["teams"] as const,
  team: (id: string) => ["teams", id] as const,
  users: ["users"] as const,
  userList: (filters: UserFilters) => ["users", "list", filters] as const,
  staff: ["users", "staff"] as const,
  articles: ["articles"] as const,
  articleList: (filters: ArticleFilters) => ["articles", "list", filters] as const,
  article: (id: string) => ["articles", "detail", id] as const,
  knowledgeSearch: (q: string, limit: number, match: KeywordMatch) =>
    ["knowledge-search", q, limit, match] as const,
  auditLogs: (filters: AuditFilters) => ["audit-logs", filters] as const,
  notifications: ["notifications"] as const,
  notificationList: ["notifications", "list"] as const,
  unreadCount: ["notifications", "unread-count"] as const,
}

export interface TicketFilters {
  /** Comma-separated statuses, e.g. "OPEN,IN_PROGRESS". */
  status?: string
  priority?: TicketPriority
  /** A category, or "none" for uncategorized tickets */
  category?: string
  /** A user id, "me" or "none". */
  assigneeId?: string
  teamId?: string
  search?: string
}

export function useTicketList(filters: TicketFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.ticketList(filters),
    queryFn: ({ pageParam }) =>
      api<Page<TicketListItem>>(`/tickets${toQuery({ ...filters, cursor: pageParam, limit: 20 })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}


export function useTicket(id: string) {
  return useQuery({
    queryKey: queryKeys.ticket(id),
    queryFn: () => api<Ticket>(`/tickets/${id}`),
    refetchInterval: fallbackPolling,
  })
}

/** A ticket's whole conversation. Conversations are short, so all pages are loaded. */
export function useTicketMessages(id: string) {
  return useQuery({
    queryKey: queryKeys.ticketMessages(id),
    queryFn: () => fetchAll<TicketMessage>(`/tickets/${id}/messages`, {}),
    refetchInterval: fallbackPolling,
  })
}

/** The stored AI summary of a ticket's conversation, if there is one. Staff only. */
export function useConversationSummary(id: string) {
  return useQuery({
    queryKey: queryKeys.conversationSummary(id),
    queryFn: () => api<ConversationSummary>(`/tickets/${id}/summary`),
    refetchInterval: fallbackPolling,
  })
}

/** Has the AI write or update the summary. Takes a few seconds. */
export function useSummarizeConversation(id: string) {
  const queryClient = useQueryClient()
  const queryKey = queryKeys.conversationSummary(id)
  return useMutation({
    mutationFn: () => api<ConversationSummary>(`/tickets/${id}/summary`, { method: "POST" }),
    onSuccess: async (result) => {
      // A read that started before this would put the old one back
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, result)
    },
    onError: (error) => toast.error(aiErrorMessage(error)),
  })
}

export interface TicketPatch {
  subject?: string
  status?: TicketStatus
  priority?: TicketPriority
  category?: TicketCategory | null
  assigneeId?: string | null
  teamId?: string | null
}

/** PATCH a ticket, then update its cached copy and refresh lists and counts. */
export function useUpdateTicket(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: TicketPatch) => api<Ticket>(`/tickets/${id}`, { method: "PATCH", body: patch }),
    onSuccess: (ticket) => {
      queryClient.setQueryData(queryKeys.ticket(id), ticket)
      void queryClient.invalidateQueries({ queryKey: ["tickets", "list"] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketSummary })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : "Could not update the ticket")
    },
  })
}

export function useTicketSummary() {
  return useQuery({
    queryKey: queryKeys.ticketSummary,
    queryFn: () => api<TicketSummary>("/tickets/summary"),
  })
}

export function useTeams(enabled = true) {
  return useQuery({
    queryKey: queryKeys.teams,
    queryFn: () => api<Team[]>("/teams"),
    enabled,
  })
}

export function useTeam(id: string) {
  return useQuery({
    queryKey: queryKeys.team(id),
    queryFn: () => api<TeamDetail>(`/teams/${id}`),
  })
}

export interface UserFilters {
  role?: Role
  search?: string
  isActive?: "true" | "false"
}

export function useUserList(filters: UserFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: queryKeys.userList(filters),
    queryFn: ({ pageParam }) =>
      api<Page<OrgUser>>(`/users${toQuery({ ...filters, cursor: pageParam, limit: 25 })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  })
}

/** Follows nextCursor until the last page. Only for lists known to be small. */
async function fetchAll<T>(path: string, params: Record<string, string>): Promise<T[]> {
  const items: T[] = []
  let cursor: string | undefined
  do {
    const page = await api<Page<T>>(`${path}${toQuery({ ...params, cursor, limit: 100 })}`)
    items.push(...page.data)
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return items
}

const STAFF_ROLES: Role[] = ["ADMIN", "MANAGER", "AGENT"]

/** Active admins, managers and agents: the people a ticket can be assigned to. Managers only. */
export function useStaff(enabled = true) {
  return useQuery({
    queryKey: queryKeys.staff,
    queryFn: async () => {
      const groups = await Promise.all(
        STAFF_ROLES.map((role) => fetchAll<OrgUser>("/users", { role, isActive: "true" }))
      )
      return groups.flat().sort((a, b) => a.firstName.localeCompare(b.firstName))
    },
    enabled,
  })
}

/** The latest notifications, for the bell. New ones arrive over the WebSocket. */
export function useNotifications(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.notificationList,
    queryFn: () => api<Page<AppNotification>>("/notifications?limit=20"),
    enabled,
  })
}

export function useUnreadCount() {
  return useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: () => api<{ count: number }>("/notifications/unread-count"),
    refetchInterval: fallbackPolling,
  })
}

/** Marks some ({ ids }), one ticket's ({ ticketId }) or all ({}) notifications read. */
export function useMarkNotificationsRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { ids?: string[]; ticketId?: string }) =>
      api<{ count: number }>("/notifications/read", { method: "POST", body }),
    onSuccess: ({ count }) => {
      if (count > 0) void queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
    },
  })
}

export interface AuditFilters {
  action?: AuditAction
  actorId?: string
  targetId?: string
  /** ISO date-time: entries at or after it */
  from?: string
}

/** The audit log, newest first. Admins only. */
export function useAuditLogs(filters: AuditFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.auditLogs(filters),
    queryFn: ({ pageParam }) =>
      api<Page<AuditLogEntry>>(`/audit-logs${toQuery({ ...filters, cursor: pageParam, limit: 50 })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 0,
  })
}

export interface ArticleFilters {
  status?: ArticleStatus
  search?: string
}

export function useArticleList(filters: ArticleFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.articleList(filters),
    queryFn: ({ pageParam }) =>
      api<Page<ArticleListItem>>(`/articles${toQuery({ ...filters, cursor: pageParam, limit: 20 })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}

/** Polls while the article is being indexed, so "Updating search…" turns into "Indexed". */
export function useArticle(id: string) {
  return useQuery({
    queryKey: queryKeys.article(id),
    queryFn: () => api<Article>(`/articles/${id}`),
    refetchInterval: (query) => (query.state.data?.indexState === "PENDING" ? 2_000 : false),
  })
}

/**
 * Hybrid search over published articles. Keeps showing the previous results
 * while the next query loads, so the list doesn't flicker as people type.
 */
/** Whether AI features are configured on the server. Doesn't change while it runs. */
export function useAiStatus() {
  return useQuery({
    queryKey: ["ai-status"],
    queryFn: () => api<{ enabled: boolean }>("/assistant/status"),
    staleTime: Infinity,
  })
}

/**
 * all: every word must match, for a search box. any: rank by shared words,
 * for text written in someone's own words, such as a ticket subject.
 */
export type KeywordMatch = "all" | "any"

export function useKnowledgeSearch(q: string, limit = 5, match: KeywordMatch = "all") {
  const query = q.trim()
  return useQuery({
    queryKey: queryKeys.knowledgeSearch(query, limit, match),
    queryFn: () => api<KnowledgeSearchResult>(`/knowledge/search${toQuery({ q: query, limit, match })}`),
    enabled: query.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}
