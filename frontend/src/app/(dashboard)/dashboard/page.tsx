import type { Metadata } from "next"
import { DashboardHome } from "@/components/dashboard/dashboard-home"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Dashboard" }

export default function DashboardPage() {
  return <DashboardHome />
}
