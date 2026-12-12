import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { TeamList } from "@/components/teams/team-list"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Teams" }

export default function TeamsPage() {
  return (
    <RequireRole roles={["ADMIN", "MANAGER", "AGENT"]}>
      <TeamList />
    </RequireRole>
  )
}
