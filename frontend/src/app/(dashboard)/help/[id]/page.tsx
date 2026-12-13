import { Suspense } from "react"
import type { Metadata } from "next"
import { ArticleView } from "@/components/knowledge/article-view"
import { Skeleton } from "@/components/ui/skeleton"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Help article" }

export default function HelpArticlePage({ params }: PageProps<"/help/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-96 w-full max-w-3xl" />}>
      {params.then(({ id }) => (
        <ArticleView id={id} />
      ))}
    </Suspense>
  )
}
