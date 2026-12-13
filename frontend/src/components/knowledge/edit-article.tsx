"use client"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api"
import { useArticle } from "@/lib/queries"
import { ArticleEditor } from "./article-editor"

export function EditArticle({ id }: { id: string }) {
  const { data, error, isPending } = useArticle(id)
  if (isPending) return <Skeleton className="mx-auto h-[32rem] w-full max-w-4xl" />
  if (!data) {
    return (
      <Alert variant="destructive" className="mx-auto max-w-4xl">
        <AlertDescription>
          {error instanceof ApiError && error.status === 404
            ? "This article doesn't exist."
            : `Could not load the article: ${error?.message}`}
        </AlertDescription>
      </Alert>
    )
  }
  // Keep the editor (and the text being edited) when a background refetch fails.
  // Keyed by id: refetches for the index status don't reset the form either.
  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert variant="destructive" className="mx-auto w-full max-w-4xl">
          <AlertDescription>
            {error instanceof ApiError && error.status === 404
              ? "This article was deleted. Copy anything you want to keep."
              : "Lost touch with the server. Your text is still here; saving may fail until it's back."}
          </AlertDescription>
        </Alert>
      )}
      <ArticleEditor key={data.id} article={data} />
    </div>
  )
}
