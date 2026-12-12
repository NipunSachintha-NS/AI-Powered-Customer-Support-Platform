import Link from "next/link"
import { AuthGate } from "@/components/auth/auth-gate"
import { UserMenu } from "@/components/auth/user-menu"

export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    <AuthGate require="authenticated">
      <div className="flex flex-1 flex-col">
        <header className="border-b">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-6">
            <Link href="/dashboard" className="font-semibold tracking-tight">
              ResolveAI
            </Link>
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
      </div>
    </AuthGate>
  )
}
