import { Suspense } from "react"
import type { Metadata } from "next"
import { TicketList, TicketTableSkeleton } from "@/components/tickets/ticket-list"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Tickets" }

export default function TicketsPage() {
  return (
    // TicketList reads the filters from the URL (useSearchParams)
    <Suspense fallback={<TicketTableSkeleton />}>
      <TicketList />
    </Suspense>
  )
}
