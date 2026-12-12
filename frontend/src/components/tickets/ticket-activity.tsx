import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDateTime, timeAgo } from "@/lib/format"
import { actorName, describeEvent } from "@/lib/tickets"
import type { TicketEvent } from "@/types/api"

/** Everything that happened to the ticket, newest first. */
export function TicketActivity({ events }: { events: TicketEvent[] }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Activity</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col gap-3">
          {[...events].reverse().map((event) => (
            <li key={event.id} className="relative flex gap-3 text-sm">
              <span className="bg-border mt-1.5 size-2 shrink-0 rounded-full" aria-hidden />
              <div className="min-w-0">
                <p>
                  <span className="font-medium">{actorName(event)}</span>{" "}
                  <span className="text-muted-foreground">{describeEvent(event)}</span>
                </p>
                <time
                  className="text-muted-foreground text-xs"
                  dateTime={event.createdAt}
                  title={formatDateTime(event.createdAt)}
                >
                  {timeAgo(event.createdAt)}
                </time>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  )
}
