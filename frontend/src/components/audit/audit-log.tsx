"use client"

import { useState } from "react"
import { Loader2Icon, ScrollTextIcon, ShieldAlertIcon, XIcon } from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDateTime, timeAgo } from "@/lib/format"
import { useAuditLogs, type AuditFilters } from "@/lib/queries"
import type { AuditAction, AuditLogEntry } from "@/types/api"
import {
  auditActionGroups,
  auditActionLabels,
  describeAudit,
  describeUserAgent,
  isWarning,
} from "./describe-audit"

const actionItems: Record<string, string> = { all: "All activity", ...auditActionLabels }

const ranges = {
  all: { label: "All time", hours: null },
  "24h": { label: "Last 24 hours", hours: 24 },
  "7d": { label: "Last 7 days", hours: 24 * 7 },
  "30d": { label: "Last 30 days", hours: 24 * 30 },
} as const
type Range = keyof typeof ranges
const rangeItems = Object.fromEntries(Object.entries(ranges).map(([key, { label }]) => [key, label]))

/** Narrows the log to one person or one thing, chosen by clicking it in the table. */
interface Focus {
  kind: "actor" | "target"
  id: string
  label: string
}

export function AuditLog() {
  const [action, setAction] = useState("all")
  // `from` is computed when the range is picked, so the query key stays stable
  const [range, setRange] = useState<{ key: Range; from?: string }>({ key: "all" })
  const [focus, setFocus] = useState<Focus | null>(null)

  const filters: AuditFilters = {
    action: action === "all" ? undefined : (action as AuditAction),
    from: range.from,
    actorId: focus?.kind === "actor" ? focus.id : undefined,
    targetId: focus?.kind === "target" ? focus.id : undefined,
  }
  const logs = useAuditLogs(filters)
  const rows = logs.data?.pages.flatMap((page) => page.data) ?? []

  const pickRange = (key: Range) => {
    const hours = ranges[key].hours
    setRange({ key, from: hours ? new Date(Date.now() - hours * 3600_000).toISOString() : undefined })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Audit log"
        description="Sign-ins and administration changes in your organization. Entries can't be edited."
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select items={actionItems} value={action} onValueChange={(v) => setAction(v ?? "all")}>
          <SelectTrigger className="sm:w-60" aria-label="Activity filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All activity</SelectItem>
            {auditActionGroups.map((group) => (
              <SelectGroup key={group.label}>
                <SelectLabel>{group.label}</SelectLabel>
                {group.actions.map((a) => (
                  <SelectItem key={a} value={a}>
                    {auditActionLabels[a]}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        <Select items={rangeItems} value={range.key} onValueChange={(v) => pickRange((v as Range) ?? "all")}>
          <SelectTrigger className="sm:w-44" aria-label="Time range">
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
        {focus && (
          <Badge variant="secondary" className="h-7 gap-1 pr-1">
            {focus.kind === "actor" ? "By" : "About"} {focus.label}
            <Button
              variant="ghost"
              size="icon-xs"
              className="size-5"
              aria-label="Clear person filter"
              onClick={() => setFocus(null)}
            >
              <XIcon />
            </Button>
          </Badge>
        )}
      </div>

      {logs.error ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load the audit log: {logs.error.message}</AlertDescription>
        </Alert>
      ) : logs.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : rows.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-lg border border-dashed py-16 text-center">
          <ScrollTextIcon className="size-8" />
          <p className="text-foreground font-medium">No activity matches these filters</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-36">When</TableHead>
                  <TableHead className="w-48">Who</TableHead>
                  <TableHead>What</TableHead>
                  <TableHead className="hidden w-44 lg:table-cell">From</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((entry) => (
                  <AuditRow key={entry.id} entry={entry} onFocus={setFocus} />
                ))}
              </TableBody>
            </Table>
          </div>
          {logs.hasNextPage && (
            <Button
              variant="outline"
              className="self-center"
              onClick={() => logs.fetchNextPage()}
              disabled={logs.isFetchingNextPage}
            >
              {logs.isFetchingNextPage && <Loader2Icon className="animate-spin" />}
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function AuditRow({ entry, onFocus }: { entry: AuditLogEntry; onFocus: (focus: Focus) => void }) {
  const warning = isWarning(entry.action)
  const device = describeUserAgent(entry.userAgent)
  const { actor, target } = entry
  const description = describeAudit(entry)

  return (
    <TableRow className="group align-top">
      <TableCell className="text-muted-foreground">
        <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>
          {timeAgo(entry.createdAt)}
        </time>
      </TableCell>
      <TableCell className="max-w-0">
        {actor ? (
          <button
            type="button"
            className="block max-w-full text-left hover:underline"
            title={`Show everything ${actor.name ?? "this person"} did`}
            onClick={() => onFocus({ kind: "actor", id: actor.id, label: actor.name ?? actor.email ?? "user" })}
          >
            <span className="block truncate font-medium">{actor.name}</span>
            <span className="text-muted-foreground block truncate text-xs">{actor.email}</span>
          </button>
        ) : (
          <span className="text-muted-foreground">{entry.action === "LOGIN_FAILED" ? "Unknown" : "System"}</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal">
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-2">
            {warning && (
              <ShieldAlertIcon className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            )}
            <Badge variant={warning ? "destructive" : "outline"}>{auditActionLabels[entry.action]}</Badge>
          </span>
          {description && <span className="text-sm">{description}</span>}
          {target && target.type !== "ORGANIZATION" && target.id !== actor?.id && (
            <button
              type="button"
              className="text-muted-foreground self-start text-xs opacity-0 group-hover:opacity-100 hover:underline focus-visible:opacity-100"
              onClick={() => onFocus({ kind: "target", id: target.id, label: target.label ?? "this item" })}
            >
              Show all activity about {target.label}
            </button>
          )}
        </div>
      </TableCell>
      <TableCell className="text-muted-foreground hidden text-xs lg:table-cell">
        <span className="block font-mono">{entry.ipAddress ?? "—"}</span>
        {device && (
          <span className="block truncate" title={entry.userAgent ?? undefined}>
            {device}
          </span>
        )}
      </TableCell>
    </TableRow>
  )
}
