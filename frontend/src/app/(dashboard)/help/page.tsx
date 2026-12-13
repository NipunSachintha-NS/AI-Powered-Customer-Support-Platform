import type { Metadata } from "next"
import { HelpCenter } from "@/components/knowledge/help-center"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Help center" }

export default function HelpPage() {
  return <HelpCenter />
}
