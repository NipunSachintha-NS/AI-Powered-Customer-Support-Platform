"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Loader2Icon } from "lucide-react"
import { toast } from "sonner"
import { GoogleSignIn } from "@/components/auth/google-sign-in"
import { useAuth } from "@/components/providers/auth-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ApiError } from "@/lib/api"
import { loginSchema } from "@/lib/validation/auth"
import { fieldErrors } from "@/lib/validation/form"
import type { User } from "@/types/auth"

export function LoginForm() {
  const { login, loginWithGoogle } = useAuth()
  const router = useRouter()
  const [errors, setErrors] = useState<Record<string, { message: string }[]>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function signIn(attempt: () => Promise<User>) {
    setErrors({})
    setFormError(null)
    setPending(true)
    try {
      const user = await attempt()
      toast.success(`Welcome back, ${user.firstName}!`)
      router.replace("/dashboard")
    } catch (error) {
      setFormError(
        error instanceof ApiError
          ? error.status === 429
            ? "Too many attempts. Please wait a minute and try again."
            : error.message
          : "Could not reach the server. Please try again."
      )
    } finally {
      setPending(false)
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)

    const parsed = loginSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)))
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    await signIn(() => login(parsed.data))
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Sign in</CardTitle>
        <CardDescription>Enter your email and password to access your workspace.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup>
            {formError && (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={!!errors.email?.length}>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                aria-invalid={!!errors.email?.length}
                required
              />
              <FieldError errors={errors.email} />
            </Field>
            <Field data-invalid={!!errors.password?.length}>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                aria-invalid={!!errors.password?.length}
                required
              />
              <FieldError errors={errors.password} />
            </Field>
            <Button type="submit" disabled={pending} className="w-full">
              {pending && <Loader2Icon className="animate-spin" />}
              Sign in
            </Button>
            <GoogleSignIn onCredential={(credential) => void signIn(() => loginWithGoogle(credential))} />
            <p className="text-muted-foreground text-center text-sm">
              New to ResolveAI?{" "}
              <Link href="/register" className="text-foreground underline underline-offset-4">
                Create a workspace
              </Link>
            </p>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
