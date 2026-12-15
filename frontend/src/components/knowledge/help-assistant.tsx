"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useMutation } from "@tanstack/react-query"
import { ArrowUpIcon, Loader2Icon, RotateCcwIcon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/components/providers/auth-provider"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LinkButton } from "@/components/ui/link-button"
import { Textarea } from "@/components/ui/textarea"
import { ApiError, apiStream } from "@/lib/api"
import type { HelpAnswer, HelpAnswerEvent } from "@/types/api"

/** The server takes at most 12 turns; older ones rarely matter. */
const MAX_TURNS = 12
/** And at most this much of each */
const MAX_TURN_LENGTH = 2_000

interface Turn {
  role: "user" | "assistant"
  content: string
  answer?: HelpAnswer
}

/** The connection broke while the answer was being written. */
class AnswerCutOffError extends Error {}

/** Asks, calling onText with the answer so far each time more of it arrives. */
async function streamAnswer(
  history: Turn[],
  onText: (answer: string) => void,
  signal: AbortSignal
): Promise<{ content: string; answer: HelpAnswer }> {
  let content = ""
  try {
    const events = apiStream<HelpAnswerEvent>("/assistant/ask", {
      method: "POST",
      signal,
      body: {
        messages: history
          .slice(-MAX_TURNS)
          .map((turn) => ({ role: turn.role, content: turn.content.slice(0, MAX_TURN_LENGTH) })),
      },
    })
    for await (const event of events) {
      if (event.type === "done") return { content: content.trimEnd(), answer: event }
      content += event.text
      onText(content)
    }
  } catch (error) {
    if (!content) throw error
  }
  // Half an answer can mislead ("refunds are free…"), so it doesn't count as one
  throw new AnswerCutOffError()
}

function errorMessage(error: Error): string {
  if (error instanceof AnswerCutOffError) return "The answer was cut off. Please ask again."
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
  // What has arrived of the answer being written
  const [partial, setPartial] = useState("")
  const logRef = useRef<HTMLDivElement>(null)
  // The question being answered; null after starting over, which drops its answer
  const request = useRef<AbortController>(null)

  const ask = useMutation({
    mutationFn: ({ history, controller }: { history: Turn[]; controller: AbortController }) =>
      streamAnswer(history, (text) => request.current === controller && setPartial(text), controller.signal),
    onSuccess: (turn, { controller }) => {
      if (request.current !== controller) return
      setPartial("")
      setTurns((current) => [...current, { role: "assistant", ...turn }])
    },
    onError: (error, { history, controller }) => {
      if (request.current !== controller) return
      setPartial("")
      // Give the question back, above anything typed since
      setTurns(history.slice(0, -1))
      const unanswered = history.at(-1)!.content
      setQuestion((typed) => (typed.trim() ? `${unanswered}\n\n${typed}` : unanswered))
      // Aborted: they left the page, so it's no news to them
      if (!controller.signal.aborted) toast.error(errorMessage(error))
    },
  })

  // Leaving the page stops the answer: every word of it costs tokens
  useEffect(() => () => request.current?.abort(), [])

  // Keep the latest message in view
  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTop = log.scrollHeight
  }, [turns.length, ask.isPending])

  // Follow the answer as it grows, unless the reader scrolled up
  useEffect(() => {
    const log = logRef.current
    if (log && log.scrollHeight - log.scrollTop - log.clientHeight < 60) log.scrollTop = log.scrollHeight
  }, [partial])

  function submit() {
    const content = question.trim()
    if (!content || ask.isPending) return
    const history: Turn[] = [...turns, { role: "user", content }]
    setTurns(history)
    setQuestion("")
    const controller = new AbortController()
    request.current = controller
    ask.mutate({ history, controller })
  }

  function startOver() {
    request.current?.abort()
    request.current = null
    ask.reset()
    setTurns([])
    setPartial("")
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
            <Button variant="ghost" size="sm" onClick={startOver}>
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
            // Screen readers wait for the whole answer instead of reading every word that arrives
            aria-busy={ask.isPending}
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
                    <LinkButton
                      variant="outline"
                      size="sm"
                      className="self-start"
                      href={ticketLink(turns.slice(0, i))}
                    >
                      Contact support
                    </LinkButton>
                  )}
                </div>
              )
            )}
            {partial && (
              <p className="bg-muted max-w-[85%] self-start rounded-2xl rounded-bl-sm px-3.5 py-2 text-sm whitespace-pre-line">
                {partial}
              </p>
            )}
            {ask.isPending && !partial && (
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
