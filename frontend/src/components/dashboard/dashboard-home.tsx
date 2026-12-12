"use client"

import { useAuth } from "@/components/providers/auth-provider"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

const roleLabels = {
  ADMIN: "Administrator",
  MANAGER: "Manager",
  AGENT: "Support agent",
  CUSTOMER: "Customer",
} as const

export function DashboardHome() {
  const { user } = useAuth()
  if (!user) return null

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.firstName}</h1>
        <p className="text-muted-foreground">
          Signed in as {roleLabels[user.role]}. Tickets, teams and the AI assistant are coming next.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {["Open tickets", "Avg. first response", "Resolved by AI"].map((title) => (
          <Card key={title}>
            <CardHeader>
              <CardDescription>{title}</CardDescription>
              <CardTitle className="text-3xl">—</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  )
}
