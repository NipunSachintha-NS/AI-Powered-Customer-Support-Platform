import { Suspense } from "react"
import type { Metadata } from "next"
import { TicketDetail, TicketDetailSkeleton } from "@/components/tickets/ticket-detail"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Ticket" }

export default function TicketPage({ params }: PageProps<"/tickets/[id]">) {
  return (
    // The id is only known at request time, so reading it needs a Suspense boundary
    <Suspense fallback={<TicketDetailSkeleton />}>
      {params.then(({ id }) => (
        <TicketDetail id={id} />
      ))}
    </Suspense>
  )
}
