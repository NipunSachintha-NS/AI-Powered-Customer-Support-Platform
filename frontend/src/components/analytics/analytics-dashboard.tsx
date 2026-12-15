"use client"

import { useState } from "react"
import { ArrowDownRightIcon, ArrowUpRightIcon, ChartColumnIcon, SparklesIcon } from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  formatDuration,
  percentChange,
  useAnalyticsOverview,
  type AnalyticsOverview,
  type RangeDays,
  type TriageField,
} from "@/lib/analytics"
import { categoryLabels, priorityLabels, timeAgo } from "@/lib/format"
import { useTeams } from "@/lib/queries"
import type { TicketPriority } from "@/types/api"
import { TrendChart, type TrendSeries } from "./trend-chart"
import "./analytics.css"

const rangeItems: Record<string, string> = { "7": "Last 7 days", "30": "Last 30 days", "90": "Last 90 days" }
const PRIORITY_ORDER: TicketPriority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"]
const SERIES: TrendSeries[] = [
  { key: "created", label: "Created", color: "var(--viz-series-1)" },
  { key: "resolved", label: "Resolved", color: "var(--viz-series-2)" },
]

export function AnalyticsDashboard() {
  const [days, setDays] = useState<RangeDays>(30)
  const [teamId, setTeamId] = useState("all")
  const teams = useTeams()
  const overview = useAnalyticsOverview(days, teamId === "all" ? undefined : teamId)

  const teamItems: Record<string, string> = {
    all: "All teams",
    ...Object.fromEntries((teams.data ?? []).map((t) => [t.id, t.name])),
  }

  return (
    <div className="viz-root flex flex-col gap-6">
      <PageHeader
        title="Analytics"
        description="How fast your team answers and resolves tickets, and how well AI triage routes them."
      />

      {/* Filters scope everything below them */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select
          items={rangeItems}
          value={String(days)}
          onValueChange={(v) => setDays(Number(v ?? 30) as RangeDays)}
        >
          <SelectTrigger className="sm:w-44" aria-label="Date range">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(rangeItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select items={teamItems} value={teamId} onValueChange={(v) => setTeamId(v ?? "all")}>
          <SelectTrigger className="sm:w-48" aria-label="Team">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(teamItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {overview.error ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load analytics: {overview.error.message}</AlertDescription>
        </Alert>
      ) : !overview.data ? (
        <DashboardSkeleton />
      ) : (
        // Refetching keeps the frame: the last numbers stay, dimmed
        <div
          className={`flex flex-col gap-6 transition-opacity ${overview.isPlaceholderData ? "opacity-60" : ""}`}
          aria-busy={overview.isFetching}
        >
          <Dashboard data={overview.data} />
        </div>
      )}
    </div>
  )
}

function Dashboard({ data }: { data: AnalyticsOverview }) {
  const { current, previous, backlog } = data
  const period = `previous ${data.range.days} days`
  const responseRate = current.created > 0 ? Math.round((current.responded / current.created) * 100) : null

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Tickets created"
          value={current.created.toLocaleString()}
          change={percentChange(current.created, previous.created)}
          period={period}
          upIsGood={null}
        />
        <StatTile
          label="Tickets resolved"
          value={current.resolved.toLocaleString()}
          change={percentChange(current.resolved, previous.resolved)}
          period={period}
          upIsGood
        />
        <StatTile
          label="Median first response"
          value={formatDuration(current.firstResponse?.[0])}
          detail={
            current.firstResponse
              ? `90% within ${formatDuration(current.firstResponse[1])}${responseRate !== null ? ` · ${responseRate}% answered` : ""}`
              : "No replies yet in this period"
          }
          change={percentChange(current.firstResponse?.[0], previous.firstResponse?.[0])}
          period={period}
          upIsGood={false}
        />
        <StatTile
          label="Median time to resolve"
          value={formatDuration(current.resolution?.[0])}
          detail={
            current.resolution
              ? `90% within ${formatDuration(current.resolution[1])}`
              : "Nothing resolved in this period"
          }
          change={percentChange(current.resolution?.[0], previous.resolution?.[0])}
          period={period}
          upIsGood={false}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Ticket volume</CardTitle>
            <CardDescription>New and resolved tickets per day</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {data.daily.every((d) => d.created === 0 && d.resolved === 0) ? (
              <EmptyChart text="No tickets were created or resolved in this period." />
            ) : (
              <TrendChart days={data.daily} series={SERIES} />
            )}
            <DailyTable days={data.daily} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Backlog now</CardTitle>
            <CardDescription>Active tickets, whatever the date range</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-5xl font-semibold tracking-tight">{backlog.total.toLocaleString()}</p>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Open</dt>
              <dd className="text-right tabular-nums">{backlog.byStatus.OPEN ?? 0}</dd>
              <dt className="text-muted-foreground">In progress</dt>
              <dd className="text-right tabular-nums">{backlog.byStatus.IN_PROGRESS ?? 0}</dd>
              <dt className="text-muted-foreground">Waiting on customer</dt>
              <dd className="text-right tabular-nums">{backlog.byStatus.WAITING_ON_CUSTOMER ?? 0}</dd>
              <dt className="text-muted-foreground">Unassigned</dt>
              <dd className="text-right tabular-nums">{backlog.unassigned}</dd>
            </dl>
            <p className="text-muted-foreground text-sm">
              {backlog.oldestUnansweredAt
                ? `Oldest ticket still waiting for a first reply was opened ${timeAgo(backlog.oldestUnansweredAt)}.`
                : "Every active ticket has had a first reply."}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>By category</CardTitle>
            <CardDescription>Tickets created in this period</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              rows={data.byCategory.map((r) => ({
                label: r.category ? categoryLabels[r.category] : "Not categorized",
                value: r.count,
              }))}
              empty="No tickets in this period."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By priority</CardTitle>
            <CardDescription>Tickets created in this period</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              // Priorities have an order: keep it rather than ranking
              rows={PRIORITY_ORDER.map((priority) => ({
                label: priorityLabels[priority],
                value: data.byPriority.find((r) => r.priority === priority)?.count ?? 0,
              }))}
              empty="No tickets in this period."
            />
          </CardContent>
        </Card>
        <TriageCard triage={data.triage} />
      </div>

      <AgentTable agents={data.agents} />
    </>
  )
}

interface StatTileProps {
  label: string
  value: string
  detail?: string
  change: number | null
  period: string
  /** null: neither direction is better (e.g. ticket volume) */
  upIsGood: boolean | null
}

/** Label, value, and the change against the previous period (icon + words, never color alone). */
function StatTile({ label, value, detail, change, period, upIsGood }: StatTileProps) {
  const good = change === null || change === 0 || upIsGood === null ? null : change > 0 === upIsGood
  const Arrow = change !== null && change < 0 ? ArrowDownRightIcon : ArrowUpRightIcon
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-1">
        <p className="text-muted-foreground text-sm">{label}</p>
        <p className="text-3xl font-semibold tracking-tight">{value}</p>
        {detail && <p className="text-muted-foreground text-xs">{detail}</p>}
        <p
          className={`flex items-center gap-1 text-xs ${
            good === null ? "text-muted-foreground" : good ? "text-[var(--viz-good)]" : "text-[var(--viz-bad)]"
          }`}
        >
          {change === null ? (
            <span className="text-muted-foreground">No data for the {period}</span>
          ) : (
            <>
              {change !== 0 && <Arrow className="size-3.5" aria-hidden />}
              <span>
                {change === 0 ? "No change" : `${change > 0 ? "+" : ""}${change}%`} vs {period}
              </span>
            </>
          )}
        </p>
      </CardContent>
    </Card>
  )
}

/** Horizontal bars on one baseline, one hue, the value at each bar's tip. */
function BarList({ rows, empty }: { rows: { label: string; value: number }[]; empty: string }) {
  const total = rows.reduce((sum, r) => sum + r.value, 0)
  if (total === 0) return <p className="text-muted-foreground text-sm">{empty}</p>
  const max = Math.max(...rows.map((r) => r.value))
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => {
        const share = Math.round((row.value / total) * 100)
        return (
          <li
            key={row.label}
            className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm"
            title={`${row.label}: ${row.value} (${share}%)`}
          >
            <span className="text-muted-foreground truncate">{row.label}</span>
            <span className="flex items-center gap-2">
              {row.value > 0 && (
                <span
                  className="h-4 rounded-r-[4px]"
                  style={{ width: `${(row.value / max) * 85}%`, background: "var(--viz-series-1)" }}
                />
              )}
              <span className="tabular-nums">{row.value}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * The AI triage scorecard: per field, how often the ticket ended up with the
 * value the AI suggested, and how often staff overrode a value it filled in.
 */
function TriageCard({ triage }: { triage: AnalyticsOverview["triage"] }) {
  const rows: { label: string; field: TriageField }[] = [
    { label: "Category", field: triage.category },
    { label: "Priority", field: triage.priority },
    { label: "Team", field: triage.team },
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SparklesIcon className="size-4 text-violet-600 dark:text-violet-400" aria-hidden />
          AI triage
        </CardTitle>
        <CardDescription>
          {triage.triaged > 0
            ? `${triage.triaged} tickets triaged. How often its suggestion stuck:`
            : "No tickets were triaged in this period."}
        </CardDescription>
      </CardHeader>
      {triage.triaged > 0 && (
        <CardContent>
          <ul className="flex flex-col gap-4">
            {rows.map(({ label, field }) => {
              const agreement = field.suggested > 0 ? Math.round((field.agreed / field.suggested) * 100) : null
              const overrideRate = field.applied > 0 ? Math.round((field.overridden / field.applied) * 100) : null
              return (
                <li key={label} className="flex flex-col gap-1.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span>{label}</span>
                    <span className="font-semibold tabular-nums">
                      {agreement === null ? "—" : `${agreement}%`}
                    </span>
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full"
                    style={{ background: "var(--viz-track)" }}
                    role="meter"
                    aria-label={`${label} suggestions kept`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={agreement ?? 0}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${agreement ?? 0}%`, background: "var(--viz-series-1)" }}
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {field.suggested === 0
                      ? "No suggestions (no team fit)"
                      : `Filled in on ${field.applied}${
                          overrideRate !== null
                            ? ` · staff changed ${field.overridden} of those (${overrideRate}%)`
                            : ""
                        }`}
                  </p>
                </li>
              )
            })}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}

function AgentTable({ agents }: { agents: AnalyticsOverview["agents"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agents</CardTitle>
        <CardDescription>
          Public replies, resolutions and first replies in this period; open tickets as of now.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {agents.length === 0 ? (
          <p className="text-muted-foreground text-sm">No agents yet.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Agent</TableHead>
                  <TableHead className="text-right">Replies</TableHead>
                  <TableHead className="text-right">Resolved</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">First replies</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Median first reply</TableHead>
                  <TableHead className="text-right">Open now</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {agents.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">
                      {a.firstName} {a.lastName}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{a.replies}</TableCell>
                    <TableCell className="text-right tabular-nums">{a.resolved}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {a.firstResponses}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {formatDuration(a.firstResponseP50)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{a.openAssigned}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/** The chart's numbers as a table, for screen readers and anyone who prefers figures. */
function DailyTable({ days }: { days: AnalyticsOverview["daily"] }) {
  return (
    <details className="text-sm">
      <summary className="text-muted-foreground hover:text-foreground cursor-pointer select-none">
        Show as table
      </summary>
      <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Day</TableHead>
              <TableHead className="text-right">Created</TableHead>
              <TableHead className="text-right">Resolved</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...days].reverse().map((d) => (
              <TableRow key={d.day}>
                <TableCell>{d.day}</TableCell>
                <TableCell className="text-right tabular-nums">{d.created}</TableCell>
                <TableCell className="text-right tabular-nums">{d.resolved}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </details>
  )
}

function EmptyChart({ text }: { text: string }) {
  return (
    <div className="text-muted-foreground flex h-60 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm">
      <ChartColumnIcon className="size-6" />
      {text}
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </div>
  )
}
