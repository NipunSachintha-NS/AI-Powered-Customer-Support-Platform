import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { ArticleList } from "@/components/knowledge/article-list"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Knowledge base" }

export default function KnowledgePage() {
  return (
    <RequireRole roles={["ADMIN", "MANAGER", "AGENT"]}>
      <ArticleList />
    </RequireRole>
  )
}
