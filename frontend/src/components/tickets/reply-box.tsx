"use client"

import { useState } from "react"
import { cn } from "cn"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { CheckIcon, Loader2Icon, LockIcon, SendIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { aiErrorMessage, api, ApiError } from "@/lib/api"
import { statusLabels } from "@/lib/format"
import { queryKeys, useAiStatus } from "@/lib/queries"
import { statusTransitions } from "@/lib/tickets"
import type { ReplySuggestion, Ticket, TicketMessage, TicketStatus } from "@/types/api"

const KEEP = "keep"

interface ReplyBoxProps {
  ticket: Ticket
  staff: boolean
}

export function ReplyBox({ ticket, staff }: ReplyBoxProps) {
  const queryClient = useQueryClient()
  const ai = useAiStatus()
  const [body, setBody] = useState("")
  const [internal, setInternal] = useState(false)
  const [statusAfter, setStatusAfter] = useState<string>(KEEP)
  // The last AI draft put in the box: its sources, and whether the knowledge base answered it
  const [draft, setDraft] = useState<ReplySuggestion | null>(null)

  const closed = ticket.status === "CLOSED"
  // On a closed ticket staff can still leave internal notes
  const asNote = staff && (internal || closed)

  const statusItems: Record<string, string> = {
    [KEEP]: `Keep as ${statusLabels[ticket.status]}`,
    ...Object.fromEntries(statusTransitions[ticket.status].map((s) => [s, `Set to ${statusLabels[s]}`])),
  }

  // Staff who pick a status with nothing written just change the status
  const hasText = body.trim().length > 0
  const statusOnly = staff && !hasText && statusAfter !== KEEP
  const canSubmit = hasText || statusOnly

  const send = useMutation({
    // What to do is fixed when it starts: typing meanwhile doesn't change it
    mutationFn: async ({ text, status }: { text: string; status: string }) => {
      if (text) {
        await api<TicketMessage>(`/tickets/${ticket.id}/messages`, {
          method: "POST",
          body: { body: text, isInternal: asNote },
        })
      }
      if (staff && status !== KEEP) {
        await api<Ticket>(`/tickets/${ticket.id}`, {
          method: "PATCH",
          body: { status: status as TicketStatus },
        })
      }
    },
    onSuccess: (_, { text, status }) => {
      if (text) {
        setBody("")
        setDraft(null)
      }
      setStatusAfter(KEEP)
      toast.success(
        text ? (asNote ? "Note added" : "Reply sent") : `Status set to ${statusLabels[status as TicketStatus]}`
      )
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : "Could not send. Please try again.")
    },
    // Replies can change the ticket's status, so refresh both the thread and the ticket
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.ticketMessages(ticket.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tickets }),
      ]),
  })

  const suggest = useMutation({
    mutationFn: () => api<ReplySuggestion>(`/tickets/${ticket.id}/reply-suggestion`, { method: "POST" }),
    onSuccess: (result) => {
      const previous = body
      setBody(result.reply)
      setDraft(result)
      if (previous.trim()) {
        toast("Your text was replaced by the AI draft", {
          action: {
            label: "Undo",
            onClick: () => {
              setBody(previous)
              setDraft(null)
            },
          },
        })
      }
    },
    onError: (error) => toast.error(aiErrorMessage(error)),
  })

  function submit() {
    send.mutate({ text: hasText ? body : "", status: staff ? statusAfter : KEEP })
  }

  if (closed && !staff) {
    return (
      <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-6 text-center text-sm">
        This ticket is closed. If you still need help, please open a new ticket.
      </p>
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (canSubmit) submit()
      }}
      className={cn(
        "flex flex-col gap-3 rounded-lg border p-3",
        asNote && "border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30"
      )}
    >
      <Label htmlFor="reply" className="sr-only">
        {asNote ? "Internal note" : "Reply"}
      </Label>
      <Textarea
        id="reply"
        value={body}
        onChange={(e) => {
          setBody(e.target.value)
          if (!e.target.value.trim()) setDraft(null)
        }}
        onKeyDown={(e) => {
          // Ctrl/Cmd + Enter sends
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return
          if (canSubmit && !send.isPending && !suggest.isPending) submit()
        }}
        rows={draft ? 8 : 4}
        maxLength={10_000}
        readOnly={suggest.isPending}
        aria-busy={suggest.isPending}
        placeholder={
          asNote
            ? "Write a note only your team can see…"
            : staff
              ? `Reply to ${ticket.customer.firstName}…`
              : "Write a reply…"
        }
        className="bg-background"
      />
      {draft && !asNote && (
        <div className="flex flex-col gap-1.5 text-xs">
          {!draft.answered && (
            <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
              <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
              The knowledge base doesn&apos;t answer this, so the draft only acknowledges the question. Add the
              answer before sending.
            </p>
          )}
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <SparklesIcon className="size-3.5" />
            {draft.sources.length > 0 ? "AI draft based on" : "AI draft. Review it before sending."}
            {draft.sources.map((source, i) => (
              <span key={i}>
                <Link
                  href={`/help/${source.articleId}`}
                  target="_blank"
                  className="text-foreground underline-offset-2 hover:underline"
                >
                  {source.heading}
                </Link>
                {i < draft.sources.length - 1 && ","}
              </span>
            ))}
          </p>
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {staff ? (
          <div className="flex flex-wrap items-center gap-3">
            {!asNote && ai.data?.enabled && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => suggest.mutate()}
                disabled={suggest.isPending || send.isPending}
              >
                {suggest.isPending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                {suggest.isPending ? "Drafting…" : "Draft with AI"}
              </Button>
            )}
            <div className="flex items-center gap-2">
              <Switch
                id="internal"
                checked={asNote}
                disabled={closed}
                onCheckedChange={(checked) => setInternal(checked)}
              />
              <Label htmlFor="internal" className="flex items-center gap-1 text-sm font-normal">
                <LockIcon className="size-3.5" />
                Internal note
              </Label>
            </div>
            <Select items={statusItems} value={statusAfter} onValueChange={(v) => setStatusAfter(v ?? KEEP)}>
              <SelectTrigger size="sm" aria-label="Status after sending">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(statusItems).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">Our team usually replies within a few hours.</span>
        )}
        <Button type="submit" disabled={!canSubmit || send.isPending || suggest.isPending} className="sm:ml-auto">
          {send.isPending ? <Loader2Icon className="animate-spin" /> : statusOnly ? <CheckIcon /> : <SendIcon />}
          {statusOnly ? statusItems[statusAfter] : asNote ? "Add note" : "Send reply"}
        </Button>
      </div>
      {closed && staff && (
        <p className="text-muted-foreground text-xs">The ticket is closed: reopen it to reply to the customer.</p>
      )}
    </form>
  )
}
