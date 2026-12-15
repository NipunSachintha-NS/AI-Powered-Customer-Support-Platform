"use client"

import { Loader2Icon, SparklesIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDateTime, timeAgo } from "@/lib/format"
import { useAiStatus, useConversationSummary, useSummarizeConversation } from "@/lib/queries"

/** Shorter conversations are quicker to read than to summarize */
const MIN_MESSAGES = 4

/**
 * Catches staff up on a long conversation. Summaries are written on request,
 * stored, and cover internal notes, so customers never see one.
 */
export function TicketSummaryCard({ ticketId, messageCount }: { ticketId: string; messageCount: number }) {
  const ai = useAiStatus()
  const stored = useConversationSummary(ticketId)
  const summarize = useSummarizeConversation(ticketId)

  // Nothing to show is fine on failure: the conversation itself is right below
  if (!stored.data) return null
  const { summary, newMessages } = stored.data
  const canAsk = ai.data?.enabled ?? false

  if (!summary) {
    if (!canAsk || messageCount < MIN_MESSAGES) return null
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-3 py-2">
        <p className="text-muted-foreground text-sm">{messageCount} messages so far. Catch up quickly?</p>
        <SummarizeButton
          label="Summarize with AI"
          busyLabel="Summarizing…"
          busy={summarize.isPending}
          onClick={() => summarize.mutate()}
        />
      </div>
    )
  }

  return (
    <Card
      size="sm"
      role="region"
      aria-label="Conversation summary"
      aria-busy={summarize.isPending}
      className="border-violet-200 bg-violet-50/40 dark:border-violet-900 dark:bg-violet-950/20"
    >
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          <SparklesIcon className="size-4 text-violet-600 dark:text-violet-400" />
          Conversation summary
        </CardTitle>
        <CardAction>
          <time
            className="text-muted-foreground text-xs"
            dateTime={summary.createdAt}
            title={formatDateTime(summary.createdAt)}
          >
            {timeAgo(summary.createdAt)}
          </time>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="break-words">{summary.situation}</p>
        {summary.progress.length > 0 && (
          <div>
            <h2 className="text-muted-foreground text-xs font-medium">So far</h2>
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
              {summary.progress.map((step, i) => (
                <li key={i} className="break-words">
                  {step}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <h2 className="text-muted-foreground text-xs font-medium">Next step</h2>
          <p className="mt-1 break-words">{summary.nextStep}</p>
        </div>
        {newMessages > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-violet-200 pt-3 dark:border-violet-900">
            <p className="text-muted-foreground text-xs">
              {newMessages === 1 ? "1 message" : `${newMessages} messages`} since this was written
            </p>
            {canAsk && (
              <SummarizeButton
                label="Update"
                busyLabel="Updating…"
                busy={summarize.isPending}
                onClick={() => summarize.mutate()}
              />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function SummarizeButton({
  label,
  busyLabel,
  busy,
  onClick,
}: {
  label: string
  busyLabel: string
  busy: boolean
  onClick: () => void
}) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} disabled={busy}>
      {busy ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
      {busy ? busyLabel : label}
    </Button>
  )
}
