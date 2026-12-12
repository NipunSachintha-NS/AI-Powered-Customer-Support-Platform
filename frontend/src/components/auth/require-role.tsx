"use client"

import { ShieldAlertIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import type { Role } from "@/types/auth"

/**
 * Hides a page from roles that can't use it. Only a convenience: the API
 * rejects the same users with 403 whatever the UI shows.
 */
export function RequireRole({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { user } = useAuth()
  if (!user) return null
  if (!roles.includes(user.role)) {
    return (
      <div className="text-muted-foreground flex flex-col items-center gap-2 py-20 text-center">
        <ShieldAlertIcon className="size-8" />
        <p className="text-foreground font-medium">You don&apos;t have access to this page</p>
        <p className="text-sm">Ask an administrator if you think you should.</p>
      </div>
    )
  }
  return children
}
