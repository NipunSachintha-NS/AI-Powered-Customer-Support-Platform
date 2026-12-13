import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { ArticleEditor } from "@/components/knowledge/article-editor"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "New article" }

export default function NewArticlePage() {
  return (
    <RequireRole roles={["ADMIN", "MANAGER", "AGENT"]}>
      <ArticleEditor />
    </RequireRole>
  )
}
