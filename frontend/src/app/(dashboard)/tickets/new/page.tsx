import { Suspense } from "react"
import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { NewTicketForm } from "@/components/tickets/new-ticket-form"
import { Skeleton } from "@/components/ui/skeleton"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "New ticket" }

export default function NewTicketPage() {
  return (
    // Agents work tickets but can't list customers, so they don't open them here
    <RequireRole roles={["CUSTOMER", "ADMIN", "MANAGER"]}>
      {/* The form reads a prefilled subject and description from the URL */}
      <Suspense fallback={<Skeleton className="mx-auto h-96 w-full max-w-2xl" />}>
        <NewTicketForm />
      </Suspense>
    </RequireRole>
  )
}
