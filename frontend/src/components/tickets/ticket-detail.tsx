"use client"

import Link from "next/link"
import { ArrowLeftIcon, SearchXIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api"
import { fullName, isStaff, timeAgo } from "@/lib/format"
import { useTicket, useTicketMessages } from "@/lib/queries"
import { PriorityBadge, StatusBadge } from "./ticket-badges"
import { TicketActivity } from "./ticket-activity"
import { TicketConversation } from "./ticket-conversation"
import { CustomerTicketProperties, StaffTicketProperties } from "./ticket-properties"
import { ReplyBox } from "./reply-box"
import { TicketSummaryCard } from "./ticket-summary-card"
import { TicketTriageCard } from "./ticket-triage-card"

export function TicketDetail({ id }: { id: string }) {
  const { user } = useAuth()
  const ticket = useTicket(id)
  const messages = useTicketMessages(id)

  if (!user) return null

  if (ticket.error) {
    // 400 = not a valid id, 404 = doesn't exist or belongs to someone else
    const notFound =
      ticket.error instanceof ApiError && (ticket.error.status === 404 || ticket.error.status === 400)
    return notFound ? <TicketNotFound /> : (
      <Alert variant="destructive">
        <AlertDescription>Could not load the ticket: {ticket.error.message}</AlertDescription>
      </Alert>
    )
  }
  if (ticket.isPending) return <TicketDetailSkeleton />

  const data = ticket.data
  const staff = isStaff(user.role)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link
          href="/tickets"
          className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm"
        >
          <ArrowLeftIcon className="size-4" />
          {staff ? "Tickets" : "My tickets"}
        </Link>
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{data.subject}</h1>
          <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
            <span>#{data.number}</span>
            <span aria-hidden>·</span>
            <span>
              Opened {timeAgo(data.createdAt)}
              {staff && ` by ${fullName(data.customer)}`}
            </span>
            <StatusBadge status={data.status} />
            <PriorityBadge priority={data.priority} />
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {messages.isPending ? (
            <Skeleton className="h-32 w-full" />
          ) : messages.error ? (
            <Alert variant="destructive">
              <AlertDescription>Could not load messages: {messages.error.message}</AlertDescription>
            </Alert>
          ) : (
            <>
              {staff && <TicketSummaryCard ticketId={id} messageCount={messages.data.length} />}
              <TicketConversation ticket={data} messages={messages.data} />
            </>
          )}
          <ReplyBox ticket={data} staff={staff} />
        </div>
        <aside className="flex flex-col gap-4">
          {staff && data.triage && <TicketTriageCard ticket={data} triage={data.triage} />}
          {staff ? <StaffTicketProperties ticket={data} /> : <CustomerTicketProperties ticket={data} />}
          <TicketActivity events={data.events} />
        </aside>
      </div>
    </div>
  )
}

function TicketNotFound() {
  return (
    <div className="text-muted-foreground flex flex-col items-center gap-3 py-20 text-center">
      <SearchXIcon className="size-8" />
      <div>
        <p className="text-foreground font-medium">Ticket not found</p>
        <p className="text-sm">It may have been removed, or you don&apos;t have access to it.</p>
      </div>
      <Button variant="outline" nativeButton={false} render={<Link href="/tickets" />}>
        Back to tickets
      </Button>
    </div>
  )
}

export function TicketDetailSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-label="Loading ticket">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    </div>
  )
}
