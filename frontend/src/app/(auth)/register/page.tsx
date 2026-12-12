import type { Metadata } from "next"
import { RegisterForm } from "@/components/auth/register-form"

// Rendered only after the client-side AuthGate resolves the session,
// so this segment can't be validated for instant navigation.
export const instant = false

export const metadata: Metadata = { title: "Create your workspace" }

export default function RegisterPage() {
  return <RegisterForm />
}
