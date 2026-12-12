import { Suspense } from "react"
import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { TeamDetail } from "@/components/teams/team-detail"
import { Skeleton } from "@/components/ui/skeleton"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Team" }

export default function TeamPage({ params }: PageProps<"/teams/[id]">) {
  return (
    <RequireRole roles={["ADMIN", "MANAGER", "AGENT"]}>
      <Suspense fallback={<Skeleton className="h-48 w-full" />}>
        {params.then(({ id }) => (
          <TeamDetail id={id} />
        ))}
      </Suspense>
    </RequireRole>
  )
}
