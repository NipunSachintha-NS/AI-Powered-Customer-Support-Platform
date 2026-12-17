import { CheckIcon, SendIcon, SparklesIcon } from "lucide-react"

const triage = [
  { label: "Category", value: "Shipping" },
  { label: "Priority", value: "High" },
  { label: "Team", value: "Deliveries" },
]

/** Each AI part appears a moment after the message it answers. */
const appear =
  "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 duration-700 fill-mode-both"

/** A still picture of the ticket page, built from HTML so it follows the theme. */
export function TicketPreview() {
  return (
    <figure className="mx-auto w-full max-w-5xl">
      <div className="bg-card overflow-hidden rounded-2xl border shadow-2xl shadow-violet-950/20 dark:shadow-black/60">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-5 py-4 sm:px-6">
          <div>
            <p className="text-muted-foreground text-xs">Ticket #214</p>
            <p className="font-medium">My parcel hasn&apos;t moved in six days</p>
          </div>
          <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            Open
          </span>
        </div>

        <div className="grid md:grid-cols-[1fr_19rem]">
          <div className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex gap-3">
              <span
                aria-hidden
                className="bg-muted flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-medium"
              >
                NP
              </span>
              <div className="text-sm">
                <p className="font-medium">Nadia Perera</p>
                <p className="mt-1 leading-relaxed">
                  Tracking has said &ldquo;in transit&rdquo; since last Friday. It&apos;s a birthday present. Is it
                  lost, and what happens now?
                </p>
              </div>
            </div>

            <div
              className={`${appear} rounded-xl border border-violet-200 bg-violet-50/60 p-4 text-sm delay-1000 dark:border-violet-900 dark:bg-violet-950/30`}
            >
              <p className="flex items-center gap-1.5 font-medium">
                <SparklesIcon className="size-4 text-violet-600 dark:text-violet-400" aria-hidden />
                AI draft
              </p>
              <p className="mt-2 leading-relaxed">
                Hi Nadia, I&apos;m sorry your parcel is stuck, especially with a birthday coming up. When tracking
                hasn&apos;t changed for five days we treat the parcel as lost, so you can choose a free replacement
                or a full refund. Which would you prefer?
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-muted-foreground text-xs">
                  Based on <span className="text-foreground">Late and lost parcels</span>
                </p>
                <span className="bg-primary text-primary-foreground inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium">
                  <SendIcon className="size-3.5" aria-hidden />
                  Send reply
                </span>
              </div>
            </div>
          </div>

          <div className="bg-muted/40 border-t p-5 sm:p-6 md:border-t-0 md:border-l">
            <div
              className={`${appear} rounded-xl border border-violet-200 bg-violet-50/60 p-4 text-sm delay-500 dark:border-violet-900 dark:bg-violet-950/30`}
            >
              <p className="flex items-center gap-1.5 font-medium">
                <SparklesIcon className="size-4 text-violet-600 dark:text-violet-400" aria-hidden />
                AI triage
              </p>
              <p className="mt-2 leading-relaxed">Parcel stuck in transit for six days; needed for a birthday.</p>
              <dl className="mt-4 flex flex-col gap-2">
                {triage.map(({ label, value }) => (
                  <div key={label} className="flex items-center justify-between">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="flex items-center gap-1.5 font-medium">
                      {value}
                      <CheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="text-muted-foreground mt-4 flex items-center justify-center gap-2 text-center text-sm">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-violet-500" />
        An example ticket. Everything in violet was written by the AI.
      </figcaption>
    </figure>
  )
}
