"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { BookOpenIcon, Loader2Icon, PlusIcon, SearchIcon } from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { fullName, timeAgo } from "@/lib/format"
import { useArticleList } from "@/lib/queries"
import type { ArticleStatus } from "@/types/api"
import { ArticleStatusBadge, IndexStateBadge } from "./article-badges"

const tabs = { all: "All", PUBLISHED: "Published", DRAFT: "Drafts" } as const
type Tab = keyof typeof tabs

/** Staff view of every article, drafts included. */
export function ArticleList() {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>("all")
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search.trim())

  const { data, error, isPending, fetchNextPage, hasNextPage, isFetchingNextPage } = useArticleList({
    status: tab === "all" ? undefined : (tab as ArticleStatus),
    search: debouncedSearch || undefined,
  })
  const articles = data?.pages.flatMap((page) => page.data) ?? []
  const filtered = tab !== "all" || !!debouncedSearch

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Knowledge base"
        description="Help articles for customers. Published articles power search and AI reply drafts."
        actions={
          <Button nativeButton={false} render={<Link href="/knowledge/new" />}>
            <PlusIcon />
            New article
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
          <TabsList>
            {Object.entries(tabs).map(([value, label]) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative flex-1">
          <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search titles"
            aria-label="Search articles by title"
            maxLength={100}
            className="pl-8"
          />
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load articles: {error.message}</AlertDescription>
        </Alert>
      ) : isPending ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : articles.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-lg border border-dashed py-16 text-center">
          <BookOpenIcon className="size-8" />
          <div>
            <p className="text-foreground font-medium">{filtered ? "No articles match" : "No articles yet"}</p>
            <p className="text-sm">
              {filtered
                ? "Try another tab or clear the search."
                : "Write the answers to common questions once, and let customers and the AI use them."}
            </p>
          </div>
          {!filtered && (
            <Button variant="outline" nativeButton={false} render={<Link href="/knowledge/new" />}>
              <PlusIcon />
              Write the first article
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Article</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Search</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {articles.map((article) => (
                  <TableRow
                    key={article.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/knowledge/${article.id}`)}
                  >
                    <TableCell className="w-full max-w-0">
                      <div className="flex min-w-0 flex-col">
                        <Link
                          href={`/knowledge/${article.id}`}
                          className="truncate font-medium hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {article.title}
                        </Link>
                        <span className="text-muted-foreground truncate text-xs">
                          {article.author ? fullName(article.author) : "Former staff member"} · {article.excerpt}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <ArticleStatusBadge status={article.status} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <IndexStateBadge state={article.indexState} />
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden text-right whitespace-nowrap sm:table-cell">
                      {timeAgo(article.updatedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {hasNextPage && (
            <Button
              variant="outline"
              className="self-center"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage && <Loader2Icon className="animate-spin" />}
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
