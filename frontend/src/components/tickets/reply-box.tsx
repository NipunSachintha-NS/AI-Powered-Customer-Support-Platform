"use client"

import { useState } from "react"
import { cn } from "cn"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Loader2Icon, LockIcon, SendIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import { statusLabels } from "@/lib/format"
import { queryKeys } from "@/lib/queries"
import { statusTransitions } from "@/lib/tickets"
import type { Ticket, TicketMessage, TicketStatus } from "@/types/api"

const KEEP = "keep"

interface ReplyBoxProps {
  ticket: Ticket
  staff: boolean
}

export function ReplyBox({ ticket, staff }: ReplyBoxProps) {
  const queryClient = useQueryClient()
  const [body, setBody] = useState("")
  const [internal, setInternal] = useState(false)
  const [statusAfter, setStatusAfter] = useState<string>(KEEP)

  const closed = ticket.status === "CLOSED"
  // On a closed ticket staff can still leave internal notes
  const asNote = staff && (internal || closed)

  const statusItems: Record<string, string> = {
    [KEEP]: `Keep as ${statusLabels[ticket.status]}`,
    ...Object.fromEntries(
      statusTransitions[ticket.status].map((s) => [s, `Set to ${statusLabels[s]}`])
    ),
  }

  const send = useMutation({
    mutationFn: async () => {
      const message = await api<TicketMessage>(`/tickets/${ticket.id}/messages`, {
        method: "POST",
        body: { body, isInternal: asNote },
      })
      if (staff && statusAfter !== KEEP) {
        await api<Ticket>(`/tickets/${ticket.id}`, {
          method: "PATCH",
          body: { status: statusAfter as TicketStatus },
        })
      }
      return message
    },
    onSuccess: () => {
      setBody("")
      setStatusAfter(KEEP)
      toast.success(asNote ? "Note added" : "Reply sent")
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
        if (body.trim()) send.mutate()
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
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          // Ctrl/Cmd + Enter sends
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && body.trim()) send.mutate()
        }}
        rows={4}
        maxLength={10_000}
        placeholder={
          asNote
            ? "Write a note only your team can see…"
            : staff
              ? `Reply to ${ticket.customer.firstName}…`
              : "Write a reply…"
        }
        className="bg-background"
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {staff ? (
          <div className="flex flex-wrap items-center gap-3">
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
        <Button type="submit" disabled={!body.trim() || send.isPending} className="sm:ml-auto">
          {send.isPending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
          {asNote ? "Add note" : "Send reply"}
        </Button>
      </div>
      {closed && staff && (
        <p className="text-muted-foreground text-xs">
          The ticket is closed: reopen it to reply to the customer.
        </p>
      )}
    </form>
  )
}
