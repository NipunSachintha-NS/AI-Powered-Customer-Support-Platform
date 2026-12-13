"use client"

import { useState, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import {
  BellIcon,
  CheckCheckIcon,
  CircleCheckIcon,
  MessageSquareIcon,
  StickyNoteIcon,
  UserPlusIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { timeAgo } from "@/lib/format"
import { useMarkNotificationsRead, useNotifications, useUnreadCount } from "@/lib/queries"
import { realtimeStatus } from "@/lib/realtime-status"
import type { AppNotification, NotificationType } from "@/types/api"
import { describeNotification } from "./describe-notification"

const icons: Record<NotificationType, LucideIcon> = {
  TICKET_ASSIGNED: UserPlusIcon,
  TICKET_ROUTED: UsersRoundIcon,
  TICKET_REPLY: MessageSquareIcon,
  TICKET_NOTE: StickyNoteIcon,
  TICKET_STATUS_CHANGED: CircleCheckIcon,
}

export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const unread = useUnreadCount()
  const list = useNotifications(open)
  const markRead = useMarkNotificationsRead()

  const count = unread.data?.count ?? 0
  const items = list.data?.data ?? []
  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications"

  const openNotification = (n: AppNotification) => {
    if (!n.readAt) markRead.mutate({ ids: [n.id] })
    router.push(`/tickets/${n.ticketId}`)
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="relative" aria-label={label} />}>
        <BellIcon />
        {count > 0 && (
          <span
            aria-hidden
            className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[22rem] max-w-[calc(100vw-2rem)] p-0">
        <DropdownMenuGroup>
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <DropdownMenuLabel className="p-0 text-sm font-semibold text-foreground">
              Notifications
            </DropdownMenuLabel>
            {count > 0 && (
              <Button variant="ghost" size="xs" onClick={() => markRead.mutate({})} disabled={markRead.isPending}>
                <CheckCheckIcon />
                Mark all read
              </Button>
            )}
          </div>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="m-0" />
        <div className="max-h-[26rem] overflow-y-auto p-1">
          {list.isPending ? (
            <div className="flex flex-col gap-2 p-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : list.error ? (
            <p className="text-muted-foreground p-4 text-center text-sm">Could not load notifications.</p>
          ) : items.length === 0 ? (
            <div className="text-muted-foreground flex flex-col items-center gap-1 px-4 py-8 text-center text-sm">
              <BellIcon className="size-6" />
              <p className="text-foreground font-medium">You&apos;re all caught up</p>
              <p>Replies and assignments on your tickets show up here.</p>
            </div>
          ) : (
            items.map((n) => <NotificationItem key={n.id} notification={n} onOpen={openNotification} />)
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function NotificationItem({
  notification: n,
  onOpen,
}: {
  notification: AppNotification
  onOpen: (n: AppNotification) => void
}) {
  const Icon = icons[n.type]
  const unread = !n.readAt
  return (
    <DropdownMenuItem onClick={() => onOpen(n)} className="items-start gap-3 px-2 py-2">
      <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={unread ? "font-medium" : "text-muted-foreground"}>{describeNotification(n)}</span>
        <span className="text-muted-foreground truncate text-xs">{n.data.subject}</span>
        {n.data.excerpt && <span className="text-muted-foreground line-clamp-2 text-xs">{n.data.excerpt}</span>}
        <span className="text-muted-foreground text-xs">{timeAgo(n.createdAt)}</span>
      </div>
      {unread && <span className="bg-primary mt-1.5 size-2 shrink-0 rounded-full" aria-label="Unread" />}
    </DropdownMenuItem>
  )
}

/** A small dot that says whether live updates are on. */
export function LiveIndicator() {
  const connected = useSyncExternalStore(realtimeStatus.subscribe, realtimeStatus.get, () => false)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className="text-muted-foreground flex items-center gap-1.5 text-xs"
            role="status"
            aria-label={connected ? "Live updates on" : "Live updates reconnecting"}
          />
        }
      >
        <span
          aria-hidden
          className={`size-2 rounded-full ${connected ? "bg-emerald-500" : "bg-amber-500 animate-pulse"}`}
        />
        <span className="hidden sm:inline">{connected ? "Live" : "Reconnecting"}</span>
      </TooltipTrigger>
      <TooltipContent>
        {connected
          ? "Changes from your team appear as they happen"
          : "Reconnecting… pages refresh every 30 seconds meanwhile"}
      </TooltipContent>
    </Tooltip>
  )
}
