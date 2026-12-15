"use client"

import { ArrowLeftIcon, PencilIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { LinkButton } from "@/components/ui/link-button"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api"
import { formatDateTime, isStaff } from "@/lib/format"
import { useArticle } from "@/lib/queries"
import { ArticleStatusBadge } from "./article-badges"
import { Markdown } from "./markdown"

/** An article as customers read it. Staff also get a link to edit it. */
export function ArticleView({ id }: { id: string }) {
  const { user } = useAuth()
  const { data, error, isPending } = useArticle(id)

  if (isPending) return <Skeleton className="mx-auto h-96 w-full max-w-3xl" />
  if (error) {
    return (
      <Alert variant="destructive" className="mx-auto max-w-3xl">
        <AlertDescription>
          {error instanceof ApiError && error.status === 404
            ? "This article doesn't exist or isn't published."
            : `Could not load the article: ${error.message}`}
        </AlertDescription>
      </Alert>
    )
  }

  const staff = !!user && isStaff(user.role)
  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex items-center justify-between gap-2">
        <LinkButton variant="ghost" size="sm" className="-ml-2" href="/help">
          <ArrowLeftIcon />
          Help center
        </LinkButton>
        {staff && (
          <LinkButton variant="outline" size="sm" href={`/knowledge/${id}`}>
            <PencilIcon />
            Edit
          </LinkButton>
        )}
      </div>
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{data.title}</h1>
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          {staff && data.status === "DRAFT" && <ArticleStatusBadge status={data.status} />}
          Updated {formatDateTime(data.updatedAt)}
        </p>
      </header>
      <Markdown className="text-base">{data.body}</Markdown>
      {user?.role === "CUSTOMER" && (
        <div className="bg-muted/40 flex flex-col items-start gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">Still need help? Our team is here.</p>
          <LinkButton variant="outline" href="/tickets/new">
            Contact support
          </LinkButton>
        </div>
      )}
    </article>
  )
}
