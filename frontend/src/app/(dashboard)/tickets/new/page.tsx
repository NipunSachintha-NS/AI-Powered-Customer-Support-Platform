import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { NewTicketForm } from "@/components/tickets/new-ticket-form"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "New ticket" }

export default function NewTicketPage() {
  return (
    // Agents work tickets but can't list customers, so they don't open them here
    <RequireRole roles={["CUSTOMER", "ADMIN", "MANAGER"]}>
      <NewTicketForm />
    </RequireRole>
  )
}
