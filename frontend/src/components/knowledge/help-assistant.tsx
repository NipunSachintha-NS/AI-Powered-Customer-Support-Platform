"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useMutation } from "@tanstack/react-query"
import { ArrowUpIcon, Loader2Icon, RotateCcwIcon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/components/providers/auth-provider"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import type { HelpAnswer } from "@/types/api"

/** The server takes at most 12 turns; older ones rarely matter. */
const MAX_TURNS = 12

interface Turn {
  role: "user" | "assistant"
  content: string
  answer?: HelpAnswer
}

function errorMessage(error: Error): string {
  if (!(error instanceof ApiError)) return "Could not reach the server. Please try again."
  if (error.status === 429) return "That's a lot of questions at once. Wait a moment and try again."
  if (error.status === 502) return "Couldn't get an answer just now. Please try again."
  return error.message
}

/** A new ticket, filled in with what the customer already asked. */
function ticketLink(turns: Turn[]): string {
  const questions = turns.filter((t) => t.role === "user").map((t) => t.content)
  const params = new URLSearchParams({
    subject: questions[0]!.slice(0, 200),
    description: questions.join("\n\n").slice(0, 10_000),
  })
  return `/tickets/new?${params}`
}

/**
 * Ask in your own words, get an answer from the help articles with links to
 * them. When the articles don't cover it, it says so and offers a ticket.
 * The conversation lives in this component; the server keeps nothing.
 */
export function HelpAssistant() {
  const { user } = useAuth()
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState("")
  const logRef = useRef<HTMLDivElement>(null)

  const ask = useMutation({
    mutationFn: (history: Turn[]) =>
      api<HelpAnswer>("/assistant/ask", {
        method: "POST",
        body: { messages: history.slice(-MAX_TURNS).map(({ role, content }) => ({ role, content })) },
      }),
    onSuccess: (answer) =>
      setTurns((current) => [...current, { role: "assistant", content: answer.answer, answer }]),
    onError: (error, history) => {
      // Give the question back, so nothing typed is lost
      setTurns(history.slice(0, -1))
      setQuestion(history.at(-1)!.content)
      toast.error(errorMessage(error))
    },
  })

  // Keep the latest message in view
  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTop = log.scrollHeight
  }, [turns.length, ask.isPending])

  function submit() {
    const content = question.trim()
    if (!content || ask.isPending) return
    const history: Turn[] = [...turns, { role: "user", content }]
    setTurns(history)
    setQuestion("")
    ask.mutate(history)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SparklesIcon className="size-4 text-violet-600 dark:text-violet-400" />
          Ask a question
        </CardTitle>
        <CardDescription>
          Answers come from our help articles. For anything about your account or an order, contact support.
        </CardDescription>
        {turns.length > 0 && (
          <CardAction>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setTurns([])
                ask.reset()
              }}
              disabled={ask.isPending}
            >
              <RotateCcwIcon />
              New conversation
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {turns.length > 0 && (
          <div
            ref={logRef}
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto"
          >
            {turns.map((turn, i) =>
              turn.role === "user" ? (
                <p
                  key={i}
                  className="bg-primary text-primary-foreground max-w-[85%] self-end rounded-2xl rounded-br-sm px-3.5 py-2 text-sm whitespace-pre-line"
                >
                  {turn.content}
                </p>
              ) : (
                <div key={i} className="flex max-w-[85%] flex-col gap-2 self-start">
                  <p className="bg-muted rounded-2xl rounded-bl-sm px-3.5 py-2 text-sm whitespace-pre-line">
                    {turn.content}
                  </p>
                  {turn.answer && turn.answer.sources.length > 0 && (
                    <p className="text-muted-foreground flex flex-wrap gap-x-1.5 px-1 text-xs">
                      From
                      {turn.answer.sources.map((source, j) => (
                        <span key={j}>
                          <Link
                            href={`/help/${source.articleId}`}
                            target="_blank"
                            className="text-foreground underline-offset-2 hover:underline"
                          >
                            {source.heading}
                          </Link>
                          {j < turn.answer!.sources.length - 1 && ","}
                        </span>
                      ))}
                    </p>
                  )}
                  {turn.answer && !turn.answer.answered && user?.role === "CUSTOMER" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="self-start"
                      nativeButton={false}
                      render={<Link href={ticketLink(turns.slice(0, i))} />}
                    >
                      Contact support
                    </Button>
                  )}
                </div>
              )
            )}
            {ask.isPending && (
              <p className="text-muted-foreground flex items-center gap-2 self-start px-1 text-sm">
                <Loader2Icon className="size-4 animate-spin" />
                Looking through the help articles…
              </p>
            )}
          </div>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              // Enter asks; Shift+Enter starts a new line
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            rows={2}
            maxLength={2_000}
            placeholder={turns.length ? "Ask a follow-up question…" : "e.g. How long does a refund take?"}
            aria-label="Your question"
            className="min-h-0 resize-none"
          />
          <Button type="submit" size="icon" aria-label="Ask" disabled={!question.trim() || ask.isPending}>
            <ArrowUpIcon />
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
