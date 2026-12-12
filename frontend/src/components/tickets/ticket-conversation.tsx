"use client"

import { cn } from "cn"
import { LockIcon } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { formatDateTime, fullName, initials, roleLabels, timeAgo } from "@/lib/format"
import type { Person, Ticket, TicketMessage } from "@/types/api"

interface EntryProps {
  author: Pick<Person, "firstName" | "lastName"> & { role?: Person["role"] }
  body: string
  createdAt: string
  internal?: boolean
}

function Entry({ author, body, createdAt, internal }: EntryProps) {
  const staff = author.role && author.role !== "CUSTOMER"
  return (
    <li className="flex gap-3">
      <Avatar className="mt-0.5 size-8">
        <AvatarFallback className={cn(staff && "bg-primary text-primary-foreground")}>
          {initials(author)}
        </AvatarFallback>
      </Avatar>
      <div
        className={cn(
          "min-w-0 flex-1 rounded-lg border px-4 py-3",
          internal && "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40"
        )}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-medium">{fullName(author)}</span>
          {staff && author.role && <Badge variant="secondary">{roleLabels[author.role]}</Badge>}
          {internal && (
            <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200">
              <LockIcon />
              Internal note
            </Badge>
          )}
          <time
            className="text-muted-foreground ml-auto text-xs"
            dateTime={createdAt}
            title={formatDateTime(createdAt)}
          >
            {timeAgo(createdAt)}
          </time>
        </div>
        <p className="mt-2 text-sm leading-relaxed break-words whitespace-pre-wrap">{body}</p>
      </div>
    </li>
  )
}

const DELETED_USER = { firstName: "Deleted", lastName: "user" }

/** The customer's original description followed by every reply, oldest first. */
export function TicketConversation({ ticket, messages }: { ticket: Ticket; messages: TicketMessage[] }) {
  return (
    <ol className="flex flex-col gap-4" aria-label="Conversation">
      <Entry
        author={{ ...ticket.customer, role: "CUSTOMER" }}
        body={ticket.description}
        createdAt={ticket.createdAt}
      />
      {messages.map((message) => (
        <Entry
          key={message.id}
          author={message.author ?? DELETED_USER}
          body={message.body}
          createdAt={message.createdAt}
          internal={message.isInternal}
        />
      ))}
    </ol>
  )
}
