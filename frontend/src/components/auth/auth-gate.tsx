"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { Loader2Icon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"

interface AuthGateProps {
  children: React.ReactNode
  /** "authenticated": only signed-in users; "guest": only signed-out users. */
  require: "authenticated" | "guest"
}

/**
 * Client-side route guard. The API still enforces every permission;
 * this only decides which screen to show.
 */
export function AuthGate({ children, require }: AuthGateProps) {
  const { status } = useAuth()
  const router = useRouter()

  const allowed =
    require === "authenticated" ? status === "authenticated" : status === "unauthenticated"

  useEffect(() => {
    if (status === "loading" || allowed) return
    router.replace(require === "authenticated" ? "/login" : "/dashboard")
  }, [status, allowed, require, router])

  if (!allowed) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2Icon className="text-muted-foreground size-6 animate-spin" aria-label="Loading" />
      </div>
    )
  }
  return children
}
