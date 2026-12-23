"use client"

import Link from "next/link"
import { ArrowRightIcon, PlusIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { PageHeader } from "@/components/layout/page-header"
import { PriorityBadge, StatusBadge } from "@/components/tickets/ticket-badges"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LinkButton } from "@/components/ui/link-button"
import { Skeleton } from "@/components/ui/skeleton"
import { fullName, isManager, isStaff, roleLabels, timeAgo } from "@/lib/format"
import { useTicketList, useTicketSummary, type TicketFilters } from "@/lib/queries"
import type { TicketSummary } from "@/types/api"

const ACTIVE = "OPEN,IN_PROGRESS,WAITING_ON_CUSTOMER"

interface Stat {
  label: string
  value: (s: TicketSummary) => number
  href: string
  hint: string
}

const staffStats: Stat[] = [
  { label: "Open", value: (s) => s.byStatus.OPEN, href: "/tickets?view=OPEN", hint: "Waiting for an agent" },
  {
    label: "In progress",
    value: (s) => s.byStatus.IN_PROGRESS,
    href: "/tickets?view=IN_PROGRESS",
    hint: "Being worked on",
  },
  {
    label: "Assigned to me",
    value: (s) => s.assignedToMe,
    href: "/tickets?view=active&assignee=me",
    hint: "Your active tickets",
  },
  {
    label: "Unassigned",
    value: (s) => s.unassigned,
    href: "/tickets?view=active&assignee=none",
    hint: "Nobody has picked these up",
  },
]

const customerStats: Stat[] = [
  {
    label: "Active requests",
    value: (s) => s.byStatus.OPEN + s.byStatus.IN_PROGRESS + s.byStatus.WAITING_ON_CUSTOMER,
    href: "/tickets?view=active",
    hint: "Still being handled",
  },
  {
    label: "Waiting on you",
    value: (s) => s.byStatus.WAITING_ON_CUSTOMER,
    href: "/tickets?view=WAITING_ON_CUSTOMER",
    hint: "We need your reply",
  },
  {
    label: "Solved",
    value: (s) => s.byStatus.RESOLVED + s.byStatus.CLOSED,
    href: "/tickets",
    hint: "Resolved or closed",
  },
]

export function DashboardHome() {
  const { user } = useAuth()
  const summary = useTicketSummary()
  if (!user) return null

  const staff = isStaff(user.role)
  const stats = staff ? staffStats : customerStats
  const canCreate = !staff || isManager(user.role)

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={`Welcome, ${user.firstName}`}
        description={
          staff
            ? `Signed in as ${roleLabels[user.role].toLowerCase()}. Here's what needs attention.`
            : "Here's the status of your support requests."
        }
        actions={
          canCreate && (
            <LinkButton href="/tickets/new">
              <PlusIcon />
              New ticket
            </LinkButton>
          )
        }
      />

      <div className={`grid gap-4 sm:grid-cols-2 ${staff ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {stats.map((stat) => (
          <Link key={stat.label} href={stat.href} className="group rounded-xl focus-visible:outline-none">
            <Card className="group-hover:ring-foreground/20 group-focus-visible:ring-ring h-full transition-shadow">
              <CardHeader>
                <CardDescription>{stat.label}</CardDescription>
                <CardTitle className="text-3xl tabular-nums">
                  {summary.data ? stat.value(summary.data) : <Skeleton className="h-9 w-12" />}
                </CardTitle>
                <p className="text-muted-foreground text-xs">{stat.hint}</p>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>

      <RecentTickets
        title={staff ? "My queue" : "Recent requests"}
        description={staff ? "Active tickets assigned to you" : "Your latest tickets"}
        filters={staff ? { status: ACTIVE, assigneeId: "me" } : { status: undefined }}
        href={staff ? "/tickets?view=active&assignee=me" : "/tickets"}
        empty={
          staff ? "Nothing assigned to you. Pick up an unassigned ticket!" : "You haven't opened any tickets yet."
        }
        showCustomer={staff}
      />
    </div>
  )
}

interface RecentTicketsProps {
  title: string
  description: string
  filters: TicketFilters
  href: string
  empty: string
  showCustomer: boolean
}

function RecentTickets({ title, description, filters, href, empty, showCustomer }: RecentTicketsProps) {
  const tickets = useTicketList(filters)
  const rows = tickets.data?.pages[0]?.data.slice(0, 5) ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        <CardAction>
          <LinkButton variant="ghost" size="sm" href={href}>
            View all
            <ArrowRightIcon />
          </LinkButton>
        </CardAction>
      </CardHeader>
      <CardContent>
        {tickets.isPending ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">{empty}</p>
        ) : (
          <ul className="-mx-2 flex flex-col">
            {rows.map((ticket) => (
              <li key={ticket.id}>
                <Link
                  href={`/tickets/${ticket.id}`}
                  className="hover:bg-muted flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{ticket.subject}</p>
                    <p className="text-muted-foreground truncate text-xs">
                      #{ticket.number}
                      {showCustomer && ` · ${fullName(ticket.customer)}`} · updated {timeAgo(ticket.updatedAt)}
                    </p>
                  </div>
                  <div className="hidden sm:block">
                    <PriorityBadge priority={ticket.priority} />
                  </div>
                  <StatusBadge status={ticket.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
