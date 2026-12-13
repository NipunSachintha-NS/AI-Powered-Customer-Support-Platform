import Link from "next/link"
import { SparklesIcon } from "lucide-react"
import type { KnowledgeHit } from "@/types/api"

/** The section path under the title, without repeating the title. */
export function sectionOf(hit: Pick<KnowledgeHit, "title" | "heading">): string | null {
  const prefix = `${hit.title} › `
  return hit.heading.startsWith(prefix) ? hit.heading.slice(prefix.length) : null
}

interface KnowledgeHitsProps {
  hits: KnowledgeHit[]
  /** Open in a new tab, e.g. from a half-filled form */
  newTab?: boolean
  compact?: boolean
}

/** Search results: title, section and the matching text. */
export function KnowledgeHits({ hits, newTab = false, compact = false }: KnowledgeHitsProps) {
  return (
    <ul className="flex flex-col gap-2">
      {hits.map((hit) => {
        const section = sectionOf(hit)
        const semanticOnly = hit.matchedBy.length === 1 && hit.matchedBy[0] === "semantic"
        return (
          <li key={hit.articleId}>
            <Link
              href={`/help/${hit.articleId}`}
              target={newTab ? "_blank" : undefined}
              className="hover:bg-muted/60 flex flex-col gap-1 rounded-lg border px-3 py-2.5 transition-colors"
            >
              <span className="flex items-center gap-2 font-medium">
                {hit.title}
                {semanticOnly && (
                  <span
                    className="text-muted-foreground flex items-center gap-1 text-xs font-normal"
                    title="Found by meaning: the article answers this in other words"
                  >
                    <SparklesIcon className="size-3" />
                    related
                  </span>
                )}
              </span>
              {section && <span className="text-muted-foreground text-xs">{section}</span>}
              {!compact && <span className="text-muted-foreground line-clamp-2 text-sm">{hit.snippet}</span>}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
