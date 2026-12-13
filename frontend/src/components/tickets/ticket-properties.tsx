"use client"

import { useState } from "react"
import { Loader2Icon, UserPlusIcon, UserMinusIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { categoryLabels, formatDateTime, fullName, isManager, priorityLabels, statusLabels } from "@/lib/format"
import { useStaff, useTeams, useUpdateTicket } from "@/lib/queries"
import { statusTransitions } from "@/lib/tickets"
import type { Ticket, TicketCategory, TicketPriority, TicketStatus } from "@/types/api"
import { PriorityBadge, StatusBadge } from "./ticket-badges"

const NONE = "none"
const categoryItems = { [NONE]: "Not categorized", ...categoryLabels }

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-muted-foreground text-xs font-medium">{label}</span>
      {children}
    </div>
  )
}

function SelectField({
  label,
  items,
  value,
  onChange,
  disabled,
}: {
  label: string
  items: Record<string, string>
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  return (
    <Row label={label}>
      <Select
        items={items}
        value={value}
        disabled={disabled}
        onValueChange={(next) => next && next !== value && onChange(next)}
      >
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(items).map(([key, text]) => (
            <SelectItem key={key} value={key}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Row>
  )
}

/** Editable ticket fields for staff. */
export function StaffTicketProperties({ ticket }: { ticket: Ticket }) {
  const { user } = useAuth()
  const manager = !!user && isManager(user.role)
  const teams = useTeams()
  const staff = useStaff(manager)
  const update = useUpdateTicket(ticket.id)
  if (!user) return null

  const statusItems = Object.fromEntries(
    [ticket.status, ...statusTransitions[ticket.status]].map((s) => [s, statusLabels[s]])
  )
  const teamItems = {
    [NONE]: "No team",
    ...Object.fromEntries((teams.data ?? []).map((t) => [t.id, t.name])),
    // Keep the current team visible even before the list loads
    ...(ticket.team && { [ticket.team.id]: ticket.team.name }),
  }
  const assigneeItems = {
    [NONE]: "Unassigned",
    ...Object.fromEntries((staff.data ?? []).map((s) => [s.id, fullName(s)])),
    ...(ticket.assignee && { [ticket.assignee.id]: fullName(ticket.assignee) }),
  }
  const busy = update.isPending

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Details</CardTitle>
        {busy && (
          <CardAction>
            <Loader2Icon className="text-muted-foreground size-4 animate-spin" aria-label="Saving" />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SelectField
          label="Status"
          items={statusItems}
          value={ticket.status}
          disabled={busy}
          onChange={(status) => update.mutate({ status: status as TicketStatus })}
        />
        <SelectField
          label="Priority"
          items={priorityLabels}
          value={ticket.priority}
          disabled={busy}
          onChange={(priority) => update.mutate({ priority: priority as TicketPriority })}
        />
        <SelectField
          label="Category"
          items={categoryItems}
          value={ticket.category ?? NONE}
          disabled={busy}
          onChange={(value) => update.mutate({ category: value === NONE ? null : (value as TicketCategory) })}
        />
        {manager ? (
          <SelectField
            label="Assignee"
            items={assigneeItems}
            value={ticket.assignee?.id ?? NONE}
            disabled={busy}
            onChange={(id) => update.mutate({ assigneeId: id === NONE ? null : id })}
          />
        ) : (
          // Agents pick up unassigned tickets and can hand back their own
          <Row label="Assignee">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className={ticket.assignee ? "" : "text-muted-foreground"}>
                {ticket.assignee ? fullName(ticket.assignee) : "Unassigned"}
              </span>
              {!ticket.assignee && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => update.mutate({ assigneeId: user.id })}>
                  <UserPlusIcon />
                  Assign to me
                </Button>
              )}
              {ticket.assignee?.id === user.id && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => update.mutate({ assigneeId: null })}>
                  <UserMinusIcon />
                  Unassign
                </Button>
              )}
            </div>
          </Row>
        )}
        <SelectField
          label="Team"
          items={teamItems}
          value={ticket.team?.id ?? NONE}
          disabled={busy}
          onChange={(id) => update.mutate({ teamId: id === NONE ? null : id })}
        />
        <Separator />
        <Row label="Customer">
          <div className="text-sm">
            <p className="font-medium">{fullName(ticket.customer)}</p>
            <p className="text-muted-foreground break-all">{ticket.customer.email}</p>
          </div>
        </Row>
        <Timestamps ticket={ticket} />
      </CardContent>
    </Card>
  )
}

function Timestamps({ ticket }: { ticket: Ticket }) {
  const rows = [
    ["Created", ticket.createdAt],
    ["First response", ticket.firstResponseAt],
    ["Resolved", ticket.resolvedAt],
    ["Closed", ticket.closedAt],
  ] as const
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
      {rows.map(
        ([label, value]) =>
          value && (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right">{formatDateTime(value)}</dd>
            </div>
          )
      )}
    </dl>
  )
}

/** Read-only details for the customer, plus a way to close their ticket. */
export function CustomerTicketProperties({ ticket }: { ticket: Ticket }) {
  const update = useUpdateTicket(ticket.id)
  const [open, setOpen] = useState(false)

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Details</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Row label="Status">
          <StatusBadge status={ticket.status} />
        </Row>
        <Row label="Priority">
          <PriorityBadge priority={ticket.priority} />
        </Row>
        <Row label="Handled by">
          <span className="text-sm">
            {ticket.assignee ? (
              `${fullName(ticket.assignee)}${ticket.team ? ` · ${ticket.team.name}` : ""}`
            ) : (
              <span className="text-muted-foreground">An agent will pick this up soon</span>
            )}
          </span>
        </Row>
        <Timestamps ticket={ticket} />
        {ticket.status !== "CLOSED" && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger render={<Button variant="outline" className="w-full" />}>Close ticket</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Close this ticket?</DialogTitle>
                <DialogDescription>
                  Close it if your problem is solved. You won&apos;t be able to reply afterwards, but you can
                  always open a new ticket.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
                <Button
                  disabled={update.isPending}
                  onClick={() =>
                    update.mutate({ status: "CLOSED" }, { onSuccess: () => setOpen(false) })
                  }
                >
                  {update.isPending && <Loader2Icon className="animate-spin" />}
                  Close ticket
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  )
}
