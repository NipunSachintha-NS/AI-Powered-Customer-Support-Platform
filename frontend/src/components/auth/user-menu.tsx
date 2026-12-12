"use client"

import { useRouter } from "next/navigation"
import { LogOutIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { Button } from "@/components/ui/button"

export function UserMenu() {
  const { user, logout } = useAuth()
  const router = useRouter()
  if (!user) return null

  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right text-sm sm:block">
        <p className="font-medium leading-none">
          {user.firstName} {user.lastName}
        </p>
        <p className="text-muted-foreground mt-1 text-xs">{user.email}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={async () => {
          await logout()
          router.replace("/login")
        }}
      >
        <LogOutIcon />
        Sign out
      </Button>
    </div>
  )
}
