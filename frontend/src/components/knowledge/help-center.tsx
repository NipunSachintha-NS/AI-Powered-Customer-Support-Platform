"use client"

import { useState } from "react"
import Link from "next/link"
import { BookOpenIcon, Loader2Icon, SearchIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { LinkButton } from "@/components/ui/link-button"
import { Skeleton } from "@/components/ui/skeleton"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useAiStatus, useArticleList, useKnowledgeSearch } from "@/lib/queries"
import { HelpAssistant } from "./help-assistant"
import { KnowledgeHits } from "./knowledge-hits"

/** Published articles, and search across them by keywords and meaning. */
export function HelpCenter() {
  const { user } = useAuth()
  const ai = useAiStatus()
  const [query, setQuery] = useState("")
  const debounced = useDebouncedValue(query.trim(), 300)
  const searching = debounced.length >= 2

  const search = useKnowledgeSearch(searching ? debounced : "", 8)
  const articles = useArticleList({ status: "PUBLISHED" })
  const all = articles.data?.pages.flatMap((page) => page.data) ?? []

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title="Help center" description="Answers to common questions. Search in your own words." />

      {ai.data?.enabled && <HelpAssistant />}

      <div className="relative">
        <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. how do I get my money back?"
          aria-label="Search the help center"
          maxLength={200}
          className="h-11 pl-10 text-base"
        />
        {search.isFetching && (
          <Loader2Icon className="text-muted-foreground absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin" />
        )}
      </div>

      <p role="status" className="sr-only">
        {searching && search.data && !search.isPlaceholderData
          ? search.data.hits.length === 0
            ? `No articles match ${debounced}`
            : `${search.data.hits.length} ${search.data.hits.length === 1 ? "article" : "articles"} found`
          : ""}
      </p>

      {searching ? (
        search.error ? (
          <Alert variant="destructive">
            <AlertDescription>Search failed: {search.error.message}</AlertDescription>
          </Alert>
        ) : !search.data ? (
          <Skeleton className="h-32" />
        ) : search.data.hits.length === 0 ? (
          <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center">
            <p className="text-foreground font-medium">No articles match “{debounced}”</p>
            {user?.role === "CUSTOMER" && (
              <>
                <p className="text-sm">Our team can help with that.</p>
                <LinkButton variant="outline" href="/tickets/new">
                  Contact support
                </LinkButton>
              </>
            )}
          </div>
        ) : (
          <section aria-label="Search results" className="flex flex-col gap-2">
            <KnowledgeHits hits={search.data.hits} />
            {search.data.mode === "keyword" && (
              <p className="text-muted-foreground text-xs">Showing exact word matches only.</p>
            )}
          </section>
        )
      ) : articles.error ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load articles: {articles.error.message}</AlertDescription>
        </Alert>
      ) : articles.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : all.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-lg border border-dashed py-16 text-center">
          <BookOpenIcon className="size-8" />
          <p className="text-foreground font-medium">No articles yet</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {all.map((article) => (
              <Link key={article.id} href={`/help/${article.id}`} className="group">
                <Card className="group-hover:bg-muted/40 h-full transition-colors">
                  <CardHeader>
                    <CardTitle className="group-hover:underline">{article.title}</CardTitle>
                    <CardDescription className="line-clamp-3">{article.excerpt}</CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            ))}
          </div>
          {articles.hasNextPage && (
            <Button
              variant="outline"
              className="self-center"
              onClick={() => articles.fetchNextPage()}
              disabled={articles.isFetchingNextPage}
            >
              {articles.isFetchingNextPage && <Loader2Icon className="animate-spin" />}
              More articles
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
