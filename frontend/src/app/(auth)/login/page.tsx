import type { Metadata } from "next"
import { LoginForm } from "@/components/auth/login-form"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Sign in" }

export default function LoginPage() {
  return <LoginForm />
}
