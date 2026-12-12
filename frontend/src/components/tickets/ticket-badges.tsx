import { cn } from "cn"
import { Badge } from "@/components/ui/badge"
import { priorityLabels, statusLabels } from "@/lib/format"
import type { TicketPriority, TicketStatus } from "@/types/api"

const statusStyles: Record<TicketStatus, string> = {
  OPEN: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  IN_PROGRESS: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  WAITING_ON_CUSTOMER: "bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  RESOLVED: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  CLOSED: "bg-muted text-muted-foreground",
}

const statusDots: Record<TicketStatus, string> = {
  OPEN: "bg-blue-500",
  IN_PROGRESS: "bg-amber-500",
  WAITING_ON_CUSTOMER: "bg-violet-500",
  RESOLVED: "bg-emerald-500",
  CLOSED: "bg-muted-foreground",
}

export function StatusBadge({ status, className }: { status: TicketStatus; className?: string }) {
  return (
    <Badge className={cn(statusStyles[status], className)}>
      <span className={cn("size-1.5 rounded-full", statusDots[status])} aria-hidden />
      {statusLabels[status]}
    </Badge>
  )
}

const priorityStyles: Record<TicketPriority, string> = {
  LOW: "border-border text-muted-foreground",
  MEDIUM: "border-border text-foreground",
  HIGH: "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-300",
  URGENT: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return (
    <Badge variant="outline" className={priorityStyles[priority]}>
      {priorityLabels[priority]}
    </Badge>
  )
}
