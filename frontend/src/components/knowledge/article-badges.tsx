import { AlertTriangleIcon, CheckIcon, Loader2Icon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { ArticleStatus, IndexState } from "@/types/api"

export function ArticleStatusBadge({ status }: { status: ArticleStatus }) {
  return status === "PUBLISHED" ? (
    <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">Published</Badge>
  ) : (
    <Badge variant="outline">Draft</Badge>
  )
}

const indexLabels: Record<IndexState, string> = {
  INDEXED: "In search",
  PENDING: "Updating search…",
  FAILED: "Indexing failed, retrying",
}

/** Whether search and AI answers use the current text (published articles only). */
export function IndexStateBadge({ state }: { state: IndexState | null | undefined }) {
  if (!state) return null
  const Icon = state === "INDEXED" ? CheckIcon : state === "PENDING" ? Loader2Icon : AlertTriangleIcon
  return (
    <Badge
      variant="outline"
      className={state === "FAILED" ? "border-destructive/40 text-destructive" : "text-muted-foreground"}
      title="Whether search and AI answers use this version"
    >
      <Icon className={state === "PENDING" ? "animate-spin" : undefined} />
      {indexLabels[state]}
    </Badge>
  )
}
