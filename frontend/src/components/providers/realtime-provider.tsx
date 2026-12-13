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

/**
 * Keeps a WebSocket open while signed in. Events are hints to refetch: the
 * API stays the source of truth, so after a reconnect everything is refetched
 * to catch up on what was missed.
 *
 * The access token goes in the handshake. When the server refuses it or ends
 * the connection (token expired, role changed), the session is refreshed and
 * the socket reconnects with the new token.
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
    let stopped = false

    const refreshLists = () => {
      listTimer ??= setTimeout(() => {
        listTimer = undefined
        void queryClient.invalidateQueries({ queryKey: ["tickets", "list"] })
        void queryClient.invalidateQueries({ queryKey: queryKeys.ticketSummary })
        void queryClient.invalidateQueries({ queryKey: ["analytics"] })
      }, LIST_REFRESH_MS)
    }

    /** New token, then try again. Gives up if the session is gone (signed out). */
    const reconnectWithFreshToken = async () => {
      const session = await refreshSession()
      if (session && !stopped) socket.connect()
    }

    socket.on("connect", () => {
      realtimeStatus.set(true)
      // Catch up on anything that happened while disconnected
      void queryClient.invalidateQueries({ queryKey: queryKeys.tickets })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
    })

    socket.on("disconnect", (reason) => {
      realtimeStatus.set(false)
      // Polling takes over until the socket is back
      void queryClient.invalidateQueries({ queryKey: queryKeys.tickets })
      // The server closed it on purpose (expired token, access changed):
      // socket.io won't retry on its own
      if (reason === "io server disconnect") void reconnectWithFreshToken()
    })

    socket.on("connect_error", (error) => {
      realtimeStatus.set(false)
      // Refused: the token has expired. Other errors retry by themselves
      if (error.message === "unauthorized") void reconnectWithFreshToken()
    })

    socket.on("ticket.changed", ({ ticketId }: { ticketId: string }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(ticketId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketMessages(ticketId) })
      refreshLists()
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
