"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { io } from "socket.io-client"
import { toast } from "sonner"
import { describeNotification } from "@/components/notifications/describe-notification"
import { api, API_URL, getAccessToken, refreshSession } from "@/lib/api"
import { queryKeys } from "@/lib/queries"
import { realtimeStatus } from "@/lib/realtime-status"
import type { AppNotification } from "@/types/api"

const apiUrl = new URL(API_URL)
/** Socket.IO is served under the API's path: http://host/api -> /api/socket.io */
const SOCKET_PATH = `${apiUrl.pathname.replace(/\/$/, "")}/socket.io`

/** Lists and counts change often in a busy team: refetch them at most once a second. */
const LIST_REFRESH_MS = 1000
/** Reconnecting after the server refused or closed the socket: 1s, 2s, 4s... up to 30s, with jitter. */
const RETRY_BASE_MS = 1000
const RETRY_MAX_MS = 30_000

/** Whether the access token is still good for a while (its exp claim, read without verifying). */
function tokenIsFresh(token: string | null, marginMs = 10_000): boolean {
  const payload = token?.split(".")[1]
  if (!payload) return false
  try {
    const { exp } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number }
    return typeof exp === "number" && exp * 1000 - marginMs > Date.now()
  } catch {
    return false
  }
}

/**
 * Keeps a WebSocket open while signed in. Events are hints to refetch: the
 * API stays the source of truth, so after a reconnect everything is refetched
 * to catch up on what was missed.
 *
 * The access token goes in the handshake. When the server refuses it or ends
 * the connection (token expired, role changed), the socket reconnects after a
 * growing, jittered delay: with a refreshed token if it was refused or has
 * expired, else with the same one. A role change closes every tab's socket at
 * once, and tabs that all refreshed together would race to rotate the cookie.
 */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    const invalidateNotifications = () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
    const socket = io(apiUrl.origin, {
      path: SOCKET_PATH,
      // No long-polling: it would need sticky sessions behind a load balancer
      transports: ["websocket"],
      auth: (send) => send({ token: getAccessToken() }),
    })
    let listTimer: ReturnType<typeof setTimeout> | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    let stopped = false

    const refreshLists = () => {
      listTimer ??= setTimeout(() => {
        listTimer = undefined
        void queryClient.invalidateQueries({ queryKey: ["tickets", "list"] })
        void queryClient.invalidateQueries({ queryKey: queryKeys.ticketSummary })
        void queryClient.invalidateQueries({ queryKey: ["analytics"] })
      }, LIST_REFRESH_MS)
    }

    /**
     * Socket.IO doesn't retry a connection the server refused or closed, so
     * this does, backing off. Gives up if the session is gone (signed out).
     */
    const reconnect = (refused: boolean) => {
      if (stopped || retryTimer) return
      const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** attempt) * (0.5 + Math.random() / 2)
      attempt += 1
      retryTimer = setTimeout(async () => {
        retryTimer = undefined
        if (refused || !tokenIsFresh(getAccessToken())) {
          const session = await refreshSession()
          if (!session) return
        }
        if (!stopped) socket.connect()
      }, delay)
    }

    socket.on("connect", () => {
      attempt = 0
      realtimeStatus.set(true)
      // Catch up on anything that happened while disconnected
      void queryClient.invalidateQueries({ queryKey: queryKeys.tickets })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
    })

    socket.on("disconnect", (reason) => {
      realtimeStatus.set(false)
      // Polling takes over until the socket is back
      void queryClient.invalidateQueries({ queryKey: queryKeys.tickets })
      // The server closed it on purpose (expired token, access changed)
      if (reason === "io server disconnect") reconnect(false)
    })

    socket.on("connect_error", (error) => {
      realtimeStatus.set(false)
      // Network errors retry by themselves (socket.active). The server's own
      // answers don't: "unauthorized" (refresh first) or "unavailable"
      if (!socket.active) reconnect(error.message === "unauthorized")
    })

    socket.on("ticket.changed", ({ ticketId }: { ticketId: string }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(ticketId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketMessages(ticketId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversationSummary(ticketId) })
      refreshLists()
    })

    // A bulk change (an agent's tickets released, a team deleted): any ticket
    // on screen may be affected
    socket.on("tickets.changed", () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tickets })
      void queryClient.invalidateQueries({ queryKey: ["analytics"] })
    })

    socket.on("notification", (notification: AppNotification) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
      // Already looking at that ticket: the page updates itself, and it's read
      if (window.location.pathname === `/tickets/${notification.ticketId}`) {
        void markTicketRead(notification.ticketId, invalidateNotifications)
        return
      }
      toast(describeNotification(notification), {
        description: notification.data.excerpt ?? notification.data.subject,
        action: {
          label: "View",
          onClick: () => router.push(`/tickets/${notification.ticketId}`),
        },
      })
    })

    socket.on("notifications.read", () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
    })

    return () => {
      stopped = true
      clearTimeout(listTimer)
      clearTimeout(retryTimer)
      socket.removeAllListeners()
      socket.disconnect()
      realtimeStatus.set(false)
    }
  }, [queryClient, router])

  // Opening a ticket reads its notifications
  const ticketId = /^\/tickets\/([0-9a-f-]{36})$/.exec(pathname)?.[1]
  useEffect(() => {
    if (!ticketId) return
    void markTicketRead(ticketId, () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications }))
  }, [ticketId, queryClient])

  return children
}

async function markTicketRead(ticketId: string, onChange: () => Promise<void>) {
  try {
    const { count } = await api<{ count: number }>("/notifications/read", {
      method: "POST",
      body: { ticketId },
    })
    if (count > 0) await onChange()
  } catch {
    // Not worth bothering the user: the bell still shows them as unread
  }
}
