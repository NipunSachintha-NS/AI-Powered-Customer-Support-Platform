"use client"

import { LightbulbIcon } from "lucide-react"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useKnowledgeSearch } from "@/lib/queries"
import type { KnowledgeHit } from "@/types/api"
import { KnowledgeHits } from "./knowledge-hits"

const MIN_LENGTH = 4

/**
 * Help articles that might answer what the customer is typing, before they
 * open a ticket. Shows nothing until there's a match, and never blocks the form.
 */
export function SuggestedArticles({ text }: { text: string }) {
  const debounced = useDebouncedValue(text.trim(), 400)
  const active = debounced.length >= MIN_LENGTH
  // A subject is written in the customer's words: any shared word counts
  const { data } = useKnowledgeSearch(active ? debounced : "", 3, "any")

  const count = active ? (data?.hits.length ?? 0) : 0
  return (
    <>
      {/* Mounted all along, so screen readers announce suggestions as they appear */}
      <p role="status" className="sr-only">
        {count > 0 ? `${count} help ${count === 1 ? "article" : "articles"} might answer your question` : ""}
      </p>
      {count > 0 && data && <SuggestionList hits={data.hits} />}
    </>
  )
}

function SuggestionList({ hits }: { hits: KnowledgeHit[] }) {
  return (
    <section
      aria-label="Suggested help articles"
      className="bg-muted/30 animate-in fade-in flex flex-col gap-2 rounded-lg border p-3"
    >
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <LightbulbIcon className="size-4 text-amber-500" />
        These articles might answer your question
      </p>
      <KnowledgeHits hits={hits} newTab compact />
    </section>
  )
}
