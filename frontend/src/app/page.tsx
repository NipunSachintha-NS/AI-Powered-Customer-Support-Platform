import Link from "next/link"
import { BotIcon, BookOpenIcon, ChartColumnIcon, TicketIcon } from "lucide-react"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { buttonVariants } from "@/components/ui/button"

const features = [
  {
    icon: TicketIcon,
    title: "Ticket management",
    text: "Create, assign and resolve customer tickets across teams.",
  },
  {
    icon: BotIcon,
    title: "AI assistant",
    text: "Classifies tickets, detects priority and drafts replies.",
  },
  {
    icon: BookOpenIcon,
    title: "Knowledge base",
    text: "Answers questions from your own documentation with RAG.",
  },
  {
    icon: ChartColumnIcon,
    title: "Analytics",
    text: "Track response times and agent performance.",
  },
]

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <span className="text-lg font-semibold tracking-tight">ResolveAI</span>
        <nav className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/login" className={buttonVariants({ variant: "ghost" })}>
            Sign in
          </Link>
          <Link href="/register" className={buttonVariants()}>
            Get started
          </Link>
        </nav>
      </header>

      <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-6 py-24 text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Customer support that answers itself
        </h1>
        <p className="text-muted-foreground max-w-xl text-lg text-pretty">
          ResolveAI helps your team manage support tickets while an AI assistant
          answers common questions from your company&apos;s documentation.
        </p>
        <div className="flex gap-3">
          <Link href="/register" className={buttonVariants({ size: "lg" })}>
            Create your workspace
          </Link>
          <Link href="/login" className={buttonVariants({ size: "lg", variant: "outline" })}>
            Sign in
          </Link>
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-6xl gap-4 px-6 pb-24 sm:grid-cols-2 lg:grid-cols-4">
        {features.map(({ icon: Icon, title, text }) => (
          <div key={title} className="rounded-xl border p-5">
            <Icon className="text-primary mb-3 size-5" />
            <h2 className="font-medium">{title}</h2>
            <p className="text-muted-foreground mt-1 text-sm">{text}</p>
          </div>
        ))}
      </section>
    </main>
  )
}
