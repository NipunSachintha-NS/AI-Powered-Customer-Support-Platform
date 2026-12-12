"use client"

import { useState } from "react"
import Link from "next/link"
import { PlusIcon, UsersRoundIcon } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { isManager } from "@/lib/format"
import { useTeams } from "@/lib/queries"
import { TeamFormDialog } from "./team-form-dialog"

export function TeamList() {
  const { user } = useAuth()
  const teams = useTeams()
  const [creating, setCreating] = useState(false)
  if (!user) return null
  const manager = isManager(user.role)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Teams"
        description="Groups of agents that tickets can be routed to."
        actions={
          manager && (
            <Button onClick={() => setCreating(true)}>
              <PlusIcon />
              New team
            </Button>
          )
        }
      />

      {teams.error ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load teams: {teams.error.message}</AlertDescription>
        </Alert>
      ) : teams.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : teams.data.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-lg border border-dashed py-16 text-center">
          <UsersRoundIcon className="size-8" />
          <div>
            <p className="text-foreground font-medium">No teams yet</p>
            <p className="text-sm">
              {manager ? "Create a team to start routing tickets." : "A manager hasn't created any teams yet."}
            </p>
          </div>
          {manager && (
            <Button variant="outline" onClick={() => setCreating(true)}>
              <PlusIcon />
              Create a team
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {teams.data.map((team) => (
            <Link key={team.id} href={`/teams/${team.id}`} className="group rounded-xl focus-visible:outline-none">
              <Card className="group-hover:ring-foreground/20 group-focus-visible:ring-ring h-full transition-shadow">
                <CardHeader>
                  <CardTitle>{team.name}</CardTitle>
                  <CardDescription className="line-clamp-2">
                    {team.description ?? "No description"}
                  </CardDescription>
                  <p className="text-muted-foreground mt-2 flex items-center gap-1.5 text-xs">
                    <UsersRoundIcon className="size-3.5" />
                    {team.memberCount} {team.memberCount === 1 ? "member" : "members"}
                  </p>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <TeamFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}
