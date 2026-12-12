import type { Metadata } from "next"
import { RequireRole } from "@/components/auth/require-role"
import { UserList } from "@/components/users/user-list"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Users" }

export default function UsersPage() {
  return (
    <RequireRole roles={["ADMIN", "MANAGER"]}>
      <UserList />
    </RequireRole>
  )
}
