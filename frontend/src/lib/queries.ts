"use client"

import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { toQuery } from "@/lib/format"
import type { Role } from "@/types/auth"
import type {
  OrgUser,
  Page,
  Team,
  TeamDetail,
  Ticket,
  TicketListItem,
  TicketMessage,
  TicketPriority,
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
  teams: ["teams"] as const,
  team: (id: string) => ["teams", id] as const,
  users: ["users"] as const,
  userList: (filters: UserFilters) => ["users", "list", filters] as const,
  staff: ["users", "staff"] as const,
}

export interface TicketFilters {
  /** Comma-separated statuses, e.g. "OPEN,IN_PROGRESS". */
  status?: string
  priority?: TicketPriority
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
  })
}

/** A ticket's whole conversation. Conversations are short, so all pages are loaded. */
export function useTicketMessages(id: string) {
  return useQuery({
    queryKey: queryKeys.ticketMessages(id),
    queryFn: () => fetchAll<TicketMessage>(`/tickets/${id}/messages`, {}),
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
