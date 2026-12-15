"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ExternalLinkIcon, FileUpIcon, Loader2Icon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/components/providers/auth-provider"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import { fullName, isManager, timeAgo } from "@/lib/format"
import { queryKeys } from "@/lib/queries"
import type { Article, ArticleStatus } from "@/types/api"
import { ArticleStatusBadge, IndexStateBadge } from "./article-badges"
import { articleFromFile, isPdf, looksBinary, MAX_IMPORT_BYTES, MAX_PDF_BYTES } from "./import-file"
import { Markdown } from "./markdown"
import { PdfImportError, readPdf } from "./read-pdf"

type Errors = { title?: string; body?: string }

function validate(title: string, body: string): Errors {
  const errors: Errors = {}
  if (title.trim().length < 3) errors.title = "The title needs at least 3 characters"
  if (title.trim().length > 200) errors.title = "Keep the title under 200 characters"
  if (!body.trim()) errors.body = "Write the article"
  return errors
}

/**
 * Create or edit an article. Agents write and edit drafts; managers also
 * publish, edit published articles, unpublish and delete.
 *
 * Every save sends the version this edit started from. If someone else saved
 * in between, the server answers 409 and nothing is overwritten.
 */
export function ArticleEditor({ article }: { article?: Article }) {
  const { user } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()

  const [title, setTitle] = useState(article?.title ?? "")
  const [body, setBody] = useState(article?.body ?? "")
  const [saved, setSaved] = useState({ title: article?.title ?? "", body: article?.body ?? "" })
  const [baseVersion, setBaseVersion] = useState(article?.version)
  const [errors, setErrors] = useState<Errors>({})
  const [conflict, setConflict] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [importing, setImporting] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const manager = !!user && isManager(user.role)
  const published = article?.status === "PUBLISHED"
  // e.g. a manager published this draft while an agent had it open
  const readOnly = published && !manager
  const dirty = !readOnly && (title !== saved.title || body !== saved.body)

  // Warn before leaving with unsaved work: closing or reloading the tab...
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  // ...and following a link inside the app, which beforeunload doesn't see
  useEffect(() => {
    if (!dirty) return
    const confirmLeave = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]")
      if (!(link instanceof HTMLAnchorElement)) return
      if (link.target === "_blank" || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
        return
      if (!window.confirm("Leave without saving? Your changes will be lost.")) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    document.addEventListener("click", confirmLeave, true)
    return () => document.removeEventListener("click", confirmLeave, true)
  }, [dirty])

  const save = useMutation({
    // A status poll still in flight must not land after the save and undo it
    onMutate: () => (article ? queryClient.cancelQueries({ queryKey: queryKeys.article(article.id) }) : undefined),
    mutationFn: (status?: ArticleStatus) =>
      article
        ? api<Article>(`/articles/${article.id}`, {
            method: "PATCH",
            body: { version: baseVersion, title, body, ...(status && { status }) },
          })
        : api<Article>("/articles", { method: "POST", body: { title, body, status: status ?? "DRAFT" } }),
    onSuccess: (result, status) => {
      queryClient.setQueryData(queryKeys.article(result.id), result)
      void queryClient.invalidateQueries({ queryKey: ["articles", "list"] })
      setSaved({ title: result.title, body: result.body })
      setTitle(result.title)
      setBody(result.body)
      setBaseVersion(result.version)
      toast.success(
        status === "PUBLISHED"
          ? "Article published"
          : status === "DRAFT" && article?.status === "PUBLISHED"
            ? "Article unpublished"
            : "Changes saved"
      )
      if (!article) router.replace(`/knowledge/${result.id}`)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) setConflict(true)
      else toast.error(error instanceof ApiError ? error.message : "Could not save. Please try again.")
    },
  })

  const remove = useMutation({
    mutationFn: () => api<void>(`/articles/${article!.id}`, { method: "DELETE" }),
    onSuccess: () => {
      // Leave first, so the deleted article's page doesn't refetch and 404
      router.push("/knowledge")
      queryClient.removeQueries({ queryKey: queryKeys.article(article!.id) })
      void queryClient.invalidateQueries({ queryKey: ["articles", "list"] })
      toast.success("Article deleted")
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not delete the article"),
  })

  async function loadLatest() {
    if (!article) return
    let latest: Article
    try {
      latest = await queryClient.fetchQuery({
        queryKey: queryKeys.article(article.id),
        queryFn: () => api<Article>(`/articles/${article.id}`),
        staleTime: 0,
      })
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not load the latest version")
      return
    }
    setTitle(latest.title)
    setBody(latest.body)
    setSaved({ title: latest.title, body: latest.body })
    setBaseVersion(latest.version)
    setConflict(false)
  }

  /** The file's text as Markdown, or null after telling the user why not. */
  async function readFile(file: File): Promise<string | null> {
    if (await isPdf(file)) {
      if (file.size > MAX_PDF_BYTES) {
        toast.error("That PDF is too large to import (over 20 MB)")
        return null
      }
      try {
        return await readPdf(file)
      } catch (error) {
        toast.error(error instanceof PdfImportError ? error.message : "Could not read that PDF")
        return null
      }
    }
    if (file.size > MAX_IMPORT_BYTES) {
      toast.error("That file is too large to be an article (over 1 MB)")
      return null
    }
    const text = await file.text()
    if (looksBinary(text)) {
      toast.error("That file type can't be imported. Use PDF, Markdown (.md) or plain text (.txt).")
      return null
    }
    return text
  }

  /** Fills a new article from a PDF, Markdown or text file, read in the browser. */
  async function importFile(file: File) {
    setImporting(true)
    const text = await readFile(file).finally(() => setImporting(false))
    if (text === null) return
    const imported = articleFromFile(file.name, text)
    if (imported.body.length > 50_000) {
      toast.error("That file is longer than an article can be (50,000 characters)")
      return
    }
    if ((title.trim() || body.trim()) && !window.confirm("Replace what you've written with the file?")) return
    setTitle(imported.title)
    setBody(imported.body)
    setErrors({})
    toast.success(`Imported ${file.name}. Check it, then save.`)
  }

  function submit(status?: ArticleStatus) {
    const next = validate(title, body)
    setErrors(next)
    if (Object.keys(next).length === 0) save.mutate(status)
  }

  if (!user) return null
  // After creating, stay busy until the article's page has loaded: no duplicates
  const busy = importing || save.isPending || remove.isPending || (!article && save.isSuccess)
  // Read-only shows the article as published, not leftover local edits
  const shownTitle = readOnly ? article.title : title
  const shownBody = readOnly ? article.body : body

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title={article ? (readOnly ? article.title : "Edit article") : "New article"}
        description={
          article ? (
            <span className="flex flex-wrap items-center gap-2">
              <ArticleStatusBadge status={article.status} />
              <IndexStateBadge state={article.indexState} />
              <span className="text-sm">
                Updated {timeAgo(article.updatedAt)}
                {article.author && ` · written by ${fullName(article.author)}`}
              </span>
            </span>
          ) : (
            "Answer a common question once. Customers find it in the help center, and the AI cites it in reply drafts."
          )
        }
        actions={
          !article ? (
            <>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"
                className="hidden"
                aria-label="PDF, Markdown or text file to import"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  // Cleared, so choosing the same file again imports it again
                  e.target.value = ""
                  if (file) void importFile(file)
                }}
              />
              <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={busy}>
                {importing ? <Loader2Icon className="animate-spin" /> : <FileUpIcon />}
                {importing ? "Reading file…" : "Import file"}
              </Button>
            </>
          ) : (
            published && (
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/help/${article.id}`} target="_blank" />}
              >
                <ExternalLinkIcon />
                View in help center
              </Button>
            )
          )
        }
      />

      {conflict && (
        <Alert variant="destructive">
          <AlertTitle>Someone else changed this article</AlertTitle>
          <AlertDescription>
            <p>Your changes were not saved. Copy anything you want to keep, then load the latest version.</p>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => void loadLatest()}>
              Load the latest version
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {readOnly && (
        <Alert>
          <AlertDescription>
            This article is published: only managers can change it. You can still read it here or in the help
            center.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent>
          <FieldGroup>
            <Field data-invalid={!!errors.title}>
              <FieldLabel htmlFor="title">Title</FieldLabel>
              <Input
                id="title"
                value={shownTitle}
                onChange={(e) => {
                  setTitle(e.target.value)
                  setErrors((current) => ({ ...current, title: undefined }))
                }}
                placeholder="e.g. How to reset your password"
                maxLength={200}
                readOnly={readOnly}
                aria-invalid={!!errors.title}
              />
              {errors.title && <FieldError>{errors.title}</FieldError>}
            </Field>

            <Field data-invalid={!!errors.body}>
              <FieldLabel htmlFor="body">Article</FieldLabel>
              <Tabs defaultValue={readOnly ? "preview" : "write"}>
                <TabsList>
                  <TabsTrigger value="write">{readOnly ? "Markdown" : "Write"}</TabsTrigger>
                  <TabsTrigger value="preview">Preview</TabsTrigger>
                </TabsList>
                <TabsContent value="write">
                  <Textarea
                    id="body"
                    value={shownBody}
                    onChange={(e) => {
                      setBody(e.target.value)
                      setErrors((current) => ({ ...current, body: undefined }))
                    }}
                    rows={18}
                    maxLength={50_000}
                    readOnly={readOnly}
                    placeholder={
                      "## A section heading\n\nWrite the answer in plain words. Use **bold**, lists and [links](https://example.com)."
                    }
                    className="font-mono text-sm"
                    aria-invalid={!!errors.body}
                  />
                </TabsContent>
                <TabsContent value="preview">
                  <div className="min-h-64 rounded-lg border px-4 py-3">
                    {shownBody.trim() ? (
                      <Markdown className="text-sm">{shownBody}</Markdown>
                    ) : (
                      <p className="text-muted-foreground text-sm">Nothing to preview yet.</p>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
              {!readOnly && (
                <FieldDescription>
                  Markdown. Each <code>##</code> heading starts a section: search and the AI find answers section
                  by section, so one topic per section works best.
                </FieldDescription>
              )}
              {errors.body && <FieldError>{errors.body}</FieldError>}
            </Field>

            {!readOnly && (
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                {article && manager && (
                  <Button
                    variant="ghost"
                    className="text-destructive hover:text-destructive sm:mr-auto"
                    onClick={() => setDeleting(true)}
                    disabled={busy}
                  >
                    <Trash2Icon />
                    Delete
                  </Button>
                )}
                <div className="flex flex-col-reverse gap-2 sm:ml-auto sm:flex-row">
                  {published ? (
                    <>
                      <Button variant="outline" onClick={() => submit("DRAFT")} disabled={busy}>
                        Unpublish
                      </Button>
                      <Button onClick={() => submit()} disabled={busy || !dirty}>
                        {save.isPending && <Loader2Icon className="animate-spin" />}
                        Save changes
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant={manager ? "outline" : "default"}
                        onClick={() => submit()}
                        disabled={busy || (!!article && !dirty)}
                      >
                        {save.isPending && !manager && <Loader2Icon className="animate-spin" />}
                        Save draft
                      </Button>
                      {manager && (
                        <Button onClick={() => submit("PUBLISHED")} disabled={busy}>
                          {save.isPending && <Loader2Icon className="animate-spin" />}
                          Publish
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
            {!readOnly && !manager && (
              <p className="text-muted-foreground text-right text-xs">A manager reviews and publishes drafts.</p>
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      {article && (
        <Dialog open={deleting} onOpenChange={setDeleting}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete “{article.title}”?</DialogTitle>
              <DialogDescription>
                It disappears from the help center, search and AI answers. This can&apos;t be undone; to hide it
                for now, unpublish it instead.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
                {remove.isPending && <Loader2Icon className="animate-spin" />}
                Delete article
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
