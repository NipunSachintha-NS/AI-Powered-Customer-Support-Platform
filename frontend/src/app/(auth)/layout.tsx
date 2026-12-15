import Link from "next/link"
import { AuthGate } from "@/components/auth/auth-gate"
import { ThemeToggle } from "@/components/layout/theme-toggle"

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="bg-muted/40 relative flex flex-1 flex-col items-center justify-center gap-6 p-6">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <Link href="/" className="text-lg font-semibold tracking-tight">
        ResolveAI
      </Link>
      <div className="w-full max-w-md">
        <AuthGate require="guest">{children}</AuthGate>
      </div>
    </main>
  )
}
