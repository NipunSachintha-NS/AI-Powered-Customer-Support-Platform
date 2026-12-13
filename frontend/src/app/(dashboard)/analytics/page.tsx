import type { Metadata } from "next"
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard"
import { RequireRole } from "@/components/auth/require-role"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Analytics" }

export default function AnalyticsPage() {
  return (
    <RequireRole roles={["ADMIN", "MANAGER"]}>
      <AnalyticsDashboard />
    </RequireRole>
  )
}
