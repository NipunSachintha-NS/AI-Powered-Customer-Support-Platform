"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { InboxIcon, Loader2Icon, PlusIcon, SearchIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { categoryLabels, fullName, isManager, isStaff, priorityLabels, timeAgo } from "@/lib/format"
import { useTicketList, type TicketFilters } from "@/lib/queries"
import type { TicketPriority } from "@/types/api"
import { PriorityBadge, StatusBadge } from "./ticket-badges"

/** Tabs across the top. "Active" is everything that still needs work. */
const views = {
  active: { label: "Active", status: "OPEN,IN_PROGRESS,WAITING_ON_CUSTOMER" },
  OPEN: { label: "Open", status: "OPEN" },
  IN_PROGRESS: { label: "In progress", status: "IN_PROGRESS" },
  WAITING_ON_CUSTOMER: { label: "Waiting", status: "WAITING_ON_CUSTOMER" },
  RESOLVED: { label: "Resolved", status: "RESOLVED" },
  CLOSED: { label: "Closed", status: "CLOSED" },
  all: { label: "All", status: undefined },
} as const
type View = keyof typeof views

const assigneeItems = { all: "Anyone", me: "Assigned to me", none: "Unassigned" }
const priorityItems = { all: "Any priority", ...priorityLabels }
const categoryItems = { all: "Any category", ...categoryLabels, none: "Not categorized" }

export function TicketList() {
  const { user } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Filters live in the URL, so the back button and shared links keep them
  const viewParam = searchParams.get("view")
  const view: View = viewParam && viewParam in views ? (viewParam as View) : "active"
  const assignee = searchParams.get("assignee") ?? "all"
  const priority = searchParams.get("priority") ?? "all"
  const category = searchParams.get("category") ?? "all"

  const [search, setSearch] = useState(searchParams.get("q") ?? "")
  const debouncedSearch = useDebouncedValue(search.trim())

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  useEffect(() => {
    if ((searchParams.get("q") ?? "") === debouncedSearch) return
    const next = new URLSearchParams(searchParams)
    if (debouncedSearch) next.set("q", debouncedSearch)
    else next.delete("q")
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }, [debouncedSearch, pathname, router, searchParams])

  const filters: TicketFilters = {
    status: views[view].status,
    assigneeId: assignee === "all" ? undefined : assignee,
    priority: priority === "all" ? undefined : (priority as TicketPriority),
    category: category === "all" ? undefined : category,
    search: debouncedSearch || undefined,
  }
  const { data, error, isPending, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useTicketList(filters)

  if (!user) return null
  const staff = isStaff(user.role)
  const canCreate = user.role === "CUSTOMER" || isManager(user.role)
  const tickets = data?.pages.flatMap((page) => page.data) ?? []
  const filtered =
    view !== "active" || assignee !== "all" || priority !== "all" || category !== "all" || !!debouncedSearch

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={staff ? "Tickets" : "My tickets"}
        description={
          staff
            ? "Every support request in your organization."
            : "Your support requests and their status."
        }
        actions={
          canCreate && (
            <Button nativeButton={false} render={<Link href="/tickets/new" />}>
              <PlusIcon />
              New ticket
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-3">
        <div className="-mx-1 overflow-x-auto px-1">
          <Tabs value={view} onValueChange={(value) => setParam("view", value === "active" ? null : value)}>
            <TabsList>
              {Object.entries(views).map(([key, { label }]) => (
                <TabsTrigger key={key} value={key}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by subject or #number"
              aria-label="Search tickets"
              className="pl-8"
            />
          </div>
          {staff && (
            <Select
              items={assigneeItems}
              value={assignee}
              onValueChange={(value) => setParam("assignee", value === "all" ? null : value)}
            >
              <SelectTrigger className="sm:w-44" aria-label="Assignee">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(assigneeItems).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select
            items={priorityItems}
            value={priority}
            onValueChange={(value) => setParam("priority", value === "all" ? null : value)}
          >
            <SelectTrigger className="sm:w-40" aria-label="Priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(priorityItems).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {staff && (
            <Select
              items={categoryItems}
              value={category}
              onValueChange={(value) => setParam("category", value === "all" ? null : value)}
            >
              <SelectTrigger className="sm:w-44" aria-label="Category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(categoryItems).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load tickets: {error.message}</AlertDescription>
        </Alert>
      ) : isPending ? (
        <TicketTableSkeleton />
      ) : tickets.length === 0 ? (
        <EmptyState filtered={filtered} canCreate={canCreate} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Priority</TableHead>
                  {staff && <TableHead className="hidden lg:table-cell">Assignee</TableHead>}
                  <TableHead className="hidden text-right sm:table-cell">Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tickets.map((ticket) => (
                  <TableRow
                    key={ticket.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/tickets/${ticket.id}`)}
                  >
                    <TableCell className="w-full max-w-0">
                      <div className="flex min-w-0 flex-col">
                        <Link
                          href={`/tickets/${ticket.id}`}
                          className="truncate font-medium hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {ticket.subject}
                        </Link>
                        <span className="text-muted-foreground truncate text-xs">
                          #{ticket.number} ·{" "}
                          {staff ? fullName(ticket.customer) : `opened ${timeAgo(ticket.createdAt)}`}
                          {ticket.category && ` · ${categoryLabels[ticket.category]}`}
                          {ticket.team && ` · ${ticket.team.name}`}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={ticket.status} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <PriorityBadge priority={ticket.priority} />
                    </TableCell>
                    {staff && (
                      <TableCell className="hidden lg:table-cell">
                        {ticket.assignee ? (
                          fullName(ticket.assignee)
                        ) : (
                          <span className="text-muted-foreground">Unassigned</span>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="text-muted-foreground hidden text-right whitespace-nowrap sm:table-cell">
                      {timeAgo(ticket.updatedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {hasNextPage && (
            <Button
              variant="outline"
              className="self-center"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage && <Loader2Icon className="animate-spin" />}
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function EmptyState({ filtered, canCreate }: { filtered: boolean; canCreate: boolean }) {
  return (
    <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-lg border border-dashed py-16 text-center">
      <InboxIcon className="size-8" />
      <div>
        <p className="text-foreground font-medium">
          {filtered ? "No tickets match these filters" : "No tickets yet"}
        </p>
        <p className="text-sm">
          {filtered
            ? "Try another tab or clear the search."
            : "New support requests will show up here."}
        </p>
      </div>
      {!filtered && canCreate && (
        <Button variant="outline" nativeButton={false} render={<Link href="/tickets/new" />}>
          <PlusIcon />
          Open a ticket
        </Button>
      )}
    </div>
  )
}

export function TicketTableSkeleton() {
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-4" aria-label="Loading tickets">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 py-1.5">
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      ))}
    </div>
  )
}
