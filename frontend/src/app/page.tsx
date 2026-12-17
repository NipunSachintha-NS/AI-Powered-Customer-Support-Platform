import { Bricolage_Grotesque } from "next/font/google"
import Link from "next/link"
import {
  BellIcon,
  ChartColumnIcon,
  CheckIcon,
  FileUpIcon,
  ScrollTextIcon,
  SearchIcon,
  SparklesIcon,
  type LucideIcon,
} from "lucide-react"
import { TicketPreview } from "@/components/landing/ticket-preview"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { LinkButton } from "@/components/ui/link-button"

const display = Bricolage_Grotesque({ subsets: ["latin"] })

const heading = `${display.className} text-3xl font-semibold tracking-tight text-balance sm:text-4xl`

const sections = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#roles", label: "Roles" },
  { href: "#security", label: "Security" },
]

const steps = [
  {
    title: "A customer asks",
    text: "They type a question in your help center. The AI answers from your published articles and links to the ones it used.",
  },
  {
    title: "No answer? It becomes a ticket",
    text: "When your articles don't cover it, the AI says so instead of guessing, and offers a ticket with the question already filled in.",
  },
  {
    title: "Your agent finishes it",
    text: "The ticket arrives sorted by category, priority and team. The agent asks for a draft, checks it and sends it.",
  },
]

const features: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: FileUpIcon,
    title: "Bring your documents",
    text: "Import Markdown, text and PDF files, or write articles in the editor. Nothing goes live until you publish it.",
  },
  {
    icon: SearchIcon,
    title: "Search by meaning",
    text: "Keyword and vector search work together, so “money back” still finds your refund policy.",
  },
  {
    icon: ScrollTextIcon,
    title: "Catch up quickly",
    text: "Get a long conversation as a short summary before you reply or hand it over.",
  },
  {
    icon: BellIcon,
    title: "Live notifications",
    text: "New replies, assignments and notes appear the moment they happen. No refreshing.",
  },
  {
    icon: ChartColumnIcon,
    title: "Analytics",
    text: "See ticket volume, first response time, time to resolve and how often AI suggestions are kept.",
  },
]

const roles = [
  { name: "Customer", text: "Asks the help center, opens tickets and follows their own conversations." },
  { name: "Agent", text: "Works on tickets, writes internal notes and drafts knowledge articles." },
  { name: "Manager", text: "Runs teams, assigns work, publishes articles and watches the numbers." },
  { name: "Admin", text: "Controls the whole workspace, including managers and other admins." },
]

const security = [
  "Every company's data is kept separate in its own workspace",
  "Passwords are hashed with Argon2id",
  "A stolen session token that is reused signs that session out",
  "Admin changes and sign-ins are kept in an audit log",
]

export default function HomePage() {
  return (
    <div data-landing className="flex flex-1 flex-col overflow-x-clip">
      {/* Always dark: the "dark" class switches the theme for everything inside */}
      <div className="dark text-foreground relative isolate bg-[oklch(0.19_0.07_288)] pb-64 sm:pb-56">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(60rem_32rem_at_50%_100%,oklch(0.5_0.22_290/0.6),transparent)]"
        />
        <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-6">
          <Link href="/" className={`${display.className} text-xl font-semibold tracking-tight`}>
            ResolveAI
          </Link>
          <nav aria-label="Page sections" className="hidden gap-7 text-sm text-violet-100/80 md:flex">
            {sections.map(({ href, label }) => (
              <a key={href} href={href} className="hover:text-white">
                {label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <LinkButton href="/login" variant="ghost">
              Sign in
            </LinkButton>
            <LinkButton href="/register">Get started</LinkButton>
          </div>
        </header>

        <section className="mx-auto flex max-w-4xl flex-col items-center px-5 pt-16 pb-16 text-center sm:px-6 sm:pt-24">
          <h1
            className={`${display.className} text-5xl leading-[1.02] font-semibold tracking-tight text-balance sm:text-7xl`}
          >
            Your docs already know <span className="text-violet-300">the answer.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-pretty text-violet-100/80">
            ResolveAI answers customers from your help articles. When a question needs a person, it sorts the
            ticket and drafts the reply.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <LinkButton href="/register" className="h-12 rounded-xl px-6 text-base">
              Create your workspace
            </LinkButton>
            <LinkButton href="#how-it-works" variant="outline" className="h-12 rounded-xl px-6 text-base">
              See how it works
            </LinkButton>
          </div>
        </section>
      </div>

      <main className="flex flex-col">
        <div className="relative z-10 -mt-64 px-5 sm:-mt-56 sm:px-6">
          <TicketPreview />
        </div>

        <section id="how-it-works" className="mx-auto w-full max-w-6xl scroll-mt-8 px-5 pt-28 sm:px-6">
          <h2 className={`${heading} max-w-xl`}>One question, from asked to solved</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {steps.map(({ title, text }, i) => (
              <li key={title} className="border-t-2 border-violet-500 pt-5">
                <span
                  aria-hidden
                  className={`${display.className} text-4xl font-semibold text-violet-600 dark:text-violet-400`}
                >
                  {i + 1}
                </span>
                <h3 className="mt-3 text-lg font-medium">{title}</h3>
                <p className="text-muted-foreground mt-2 leading-relaxed text-pretty">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className="mx-auto w-full max-w-6xl scroll-mt-8 px-5 pt-28 sm:px-6">
          <h2 className={`${heading} max-w-xl`}>Help for customers, and for the people helping them</h2>

          <div className="mt-12 grid items-center gap-8 rounded-3xl bg-violet-50 p-6 sm:p-10 lg:grid-cols-2 lg:gap-14 dark:bg-violet-950/30">
            <div>
              <h3 className={`${display.className} text-2xl font-semibold tracking-tight`}>
                Answers that show where they came from
              </h3>
              <p className="text-muted-foreground mt-3 leading-relaxed text-pretty">
                The assistant uses only your published articles, writes its answer as you watch, and names its
                sources so customers can read more.
              </p>
            </div>
            <div className="bg-card flex flex-col gap-3 rounded-2xl border p-5 text-sm shadow-lg shadow-violet-950/5">
              <p className="bg-primary text-primary-foreground max-w-[85%] self-end rounded-2xl rounded-br-sm px-4 py-2.5">
                Can I return shoes I wore once?
              </p>
              <p className="max-w-[90%] self-start rounded-2xl rounded-bl-sm bg-violet-100 px-4 py-2.5 leading-relaxed dark:bg-violet-950">
                Only if they were worn indoors and still look new. You have 30 days from delivery, and the return
                label is free.
              </p>
              <p className="text-muted-foreground flex items-center gap-1.5 px-1 text-xs">
                <SparklesIcon className="size-3.5 text-violet-600 dark:text-violet-400" aria-hidden />
                From <span className="text-foreground underline underline-offset-2">Returns and exchanges</span>
              </p>
            </div>
          </div>

          <ul className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-6">
            {features.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className={i < 3 ? "lg:col-span-2" : "lg:col-span-3"}>
                <Icon className="size-6 text-violet-600 dark:text-violet-400" aria-hidden />
                <h3 className="mt-4 font-medium">{title}</h3>
                <p className="text-muted-foreground mt-1.5 max-w-md leading-relaxed text-pretty">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <div className="mx-auto grid w-full max-w-6xl gap-x-16 gap-y-24 px-5 py-28 sm:px-6 lg:grid-cols-2">
          <section id="roles" className="scroll-mt-8">
            <h2 className={heading}>Everyone sees what they need</h2>
            <dl className="mt-8 divide-y border-y">
              {roles.map(({ name, text }) => (
                <div key={name} className="grid gap-1 py-4 sm:grid-cols-[7rem_1fr] sm:gap-4">
                  <dt className="font-medium">{name}</dt>
                  <dd className="text-muted-foreground text-pretty">{text}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="security" className="scroll-mt-8">
            <h2 className={heading}>Careful with customer data</h2>
            <ul className="mt-8 divide-y border-y">
              {security.map((text) => (
                <li key={text} className="flex gap-3 py-4">
                  <CheckIcon
                    className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden
                  />
                  <span className="text-pretty">{text}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="dark text-foreground bg-[oklch(0.19_0.07_288)] bg-[radial-gradient(50rem_24rem_at_50%_120%,oklch(0.5_0.22_290/0.6),transparent)] px-5 py-24 text-center sm:px-6">
          <h2 className={`${display.className} text-4xl font-semibold tracking-tight text-balance sm:text-5xl`}>
            Put your docs to work
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-lg text-pretty text-violet-100/80">
            Create a workspace, publish your first article and ask it a question.
          </p>
          <LinkButton href="/register" className="mt-8 h-12 rounded-xl px-6 text-base">
            Create your workspace
          </LinkButton>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-6 text-sm sm:px-6">
        <p className="text-muted-foreground">ResolveAI, AI-powered customer support</p>
        <div className="flex items-center gap-2">
          <LinkButton href="/login" variant="ghost">
            Sign in
          </LinkButton>
          <ThemeToggle />
        </div>
      </footer>
    </div>
  )
}
