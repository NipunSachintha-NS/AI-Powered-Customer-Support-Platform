import type { Metadata } from "next"
import { AuditLog } from "@/components/audit/audit-log"
import { RequireRole } from "@/components/auth/require-role"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Audit log" }

export default function AuditPage() {
  return (
    <RequireRole roles={["ADMIN"]}>
      <AuditLog />
    </RequireRole>
  )
}
