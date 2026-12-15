import { CheckIcon, SparklesIcon } from "lucide-react"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { categoryLabels, formatDateTime, priorityLabels, timeAgo } from "@/lib/format"
import type { Ticket, TicketTriage } from "@/types/api"

function Suggestion({
  label,
  value,
  applied,
  current,
}: {
  label: string
  value: string
  applied: boolean
  /** What the ticket has instead, when the suggestion wasn't used */
  current: string | null
}) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap items-center justify-end gap-x-1.5 text-right">
        <span className="font-medium">{value}</span>
        {applied ? (
          <CheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-label="applied" />
        ) : (
          current !== value && (
            <span className="text-muted-foreground text-xs">{current ? `kept ${current}` : "not applied"}</span>
          )
        )}
      </dd>
    </div>
  )
}

/**
 * What AI triage made of the ticket. Suggestions only filled fields nobody
 * had set; where staff had decided, their choice was kept.
 */
export function TicketTriageCard({ ticket, triage }: { ticket: Ticket; triage: TicketTriage }) {
  return (
    <Card size="sm" className="border-violet-200 bg-violet-50/40 dark:border-violet-900 dark:bg-violet-950/20">
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          <SparklesIcon className="size-4 text-violet-600 dark:text-violet-400" />
          AI triage
        </CardTitle>
        <CardAction>
          <time
            className="text-muted-foreground text-xs"
            dateTime={triage.createdAt}
            title={formatDateTime(triage.createdAt)}
          >
            {timeAgo(triage.createdAt)}
          </time>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>{triage.summary}</p>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5">
          <Suggestion
            label="Category"
            value={categoryLabels[triage.category]}
            applied={triage.appliedCategory}
            current={ticket.category && categoryLabels[ticket.category]}
          />
          <Suggestion
            label="Priority"
            value={priorityLabels[triage.priority]}
            applied={triage.appliedPriority}
            current={priorityLabels[ticket.priority]}
          />
          <Suggestion
            label="Team"
            value={triage.team?.name ?? "None fits"}
            applied={triage.appliedTeam}
            current={triage.team ? (ticket.team?.name ?? null) : "None fits"}
          />
        </dl>
        <p className="text-muted-foreground text-xs">{triage.reason}</p>
      </CardContent>
    </Card>
  )
}
