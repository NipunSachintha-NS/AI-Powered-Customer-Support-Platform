import { Suspense } from "react"
import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { EditArticle } from "@/components/knowledge/edit-article"
import { Skeleton } from "@/components/ui/skeleton"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Edit article" }

export default function EditArticlePage({ params }: PageProps<"/knowledge/[id]">) {
  return (
    <RequireRole roles={["ADMIN", "MANAGER", "AGENT"]}>
      <Suspense fallback={<Skeleton className="mx-auto h-[32rem] w-full max-w-4xl" />}>
        {params.then(({ id }) => (
          <EditArticle id={id} />
        ))}
      </Suspense>
    </RequireRole>
  )
}
