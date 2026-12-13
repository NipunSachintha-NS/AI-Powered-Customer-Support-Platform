"use client"

import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { toQuery } from "@/lib/format"
import type { TicketCategory, TicketPriority, TicketStatus } from "@/types/api"

export type RangeDays = 7 | 30 | 90

export interface PeriodStats {
  created: number
  resolved: number
  /** Tickets created in the period that got a first reply */
  responded: number
  /** Seconds to first staff reply: [median, 90th percentile] */
  firstResponse: [number, number] | null
  /** Seconds to resolution: [median, 90th percentile] */
  resolution: [number, number] | null
}

export interface TriageField {
  suggested: number
  applied: number
  overridden: number
  agreed: number
}

export interface AnalyticsOverview {
  range: { days: RangeDays; tz: string; from: string; to: string }
  current: PeriodStats
  previous: PeriodStats
  backlog: {
    total: number
    unassigned: number
    byStatus: Partial<Record<TicketStatus, number>>
    oldestUnansweredAt: string | null
  }
  daily: { day: string; created: number; resolved: number }[]
  byCategory: { category: TicketCategory | null; count: number }[]
  byPriority: { priority: TicketPriority; count: number }[]
  agents: {
    id: string
    firstName: string
    lastName: string
    replies: number
    resolved: number
    openAssigned: number
    firstResponses: number
    firstResponseP50: number | null
  }[]
  triage: { triaged: number; category: TriageField; priority: TriageField; team: TriageField }
}

/** The browser's time zone, so "today" means the manager's today. */
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

export function useAnalyticsOverview(days: RangeDays, teamId?: string) {
  return useQuery({
    queryKey: ["analytics", "overview", days, teamId ?? null],
    queryFn: () => api<AnalyticsOverview>(`/analytics/overview${toQuery({ days, teamId, tz: timeZone() })}`),
    // Switching filters keeps the last numbers on screen (dimmed) instead of flashing
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}

/** 45 s, 12 min, 3 h 20 min, 2.5 days. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—"
  if (seconds < 60) return `${Math.round(seconds)} s`
  const minutes = seconds / 60
  if (minutes < 60) return `${Math.round(minutes)} min`
  const hours = minutes / 60
  if (hours < 24) {
    const h = Math.floor(hours)
    const m = Math.round(minutes - h * 60)
    return m > 0 && h < 10 ? `${h} h ${m} min` : `${Math.round(hours)} h`
  }
  const days = hours / 24
  return `${days < 10 ? days.toFixed(1) : Math.round(days)} days`
}

/**
 * Change against the previous period, as a whole percentage. null when there's
 * nothing to compare with.
 */
export function percentChange(current: number | null | undefined, previous: number | null | undefined) {
  if (current === null || current === undefined || !previous) return null
  return Math.round(((current - previous) / previous) * 100)
}
