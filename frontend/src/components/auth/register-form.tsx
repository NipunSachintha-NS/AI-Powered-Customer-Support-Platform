"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Loader2Icon } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/components/providers/auth-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ApiError } from "@/lib/api"
import { registerSchema } from "@/lib/validation/auth"
import { fieldErrors } from "@/lib/validation/form"

type FieldName = "organizationName" | "firstName" | "lastName" | "email" | "password"

export function RegisterForm() {
  const { register } = useAuth()
  const router = useRouter()
  const [errors, setErrors] = useState<Record<string, { message: string }[]>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)

    const parsed = registerSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget))
    )
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    setPending(true)
    try {
      const user = await register(parsed.data)
      toast.success(`Welcome to ResolveAI, ${user.firstName}!`)
      router.replace("/dashboard")
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setErrors({ email: [{ message: "This email is already registered" }] })
      } else {
        setFormError(
          error instanceof ApiError ? error.message : "Could not reach the server. Please try again."
        )
      }
    } finally {
      setPending(false)
    }
  }

  const invalid = (name: FieldName) => !!errors[name]?.length

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Create your workspace</CardTitle>
        <CardDescription>
          Set up ResolveAI for your company. You&apos;ll be its first admin.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup>
            {formError && (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={invalid("organizationName")}>
              <FieldLabel htmlFor="organizationName">Company name</FieldLabel>
              <Input
                id="organizationName"
                name="organizationName"
                autoComplete="organization"
                placeholder="Acme Inc."
                aria-invalid={invalid("organizationName")}
              />
              <FieldError errors={errors.organizationName} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={invalid("firstName")}>
                <FieldLabel htmlFor="firstName">First name</FieldLabel>
                <Input
                  id="firstName"
                  name="firstName"
                  autoComplete="given-name"
                  aria-invalid={invalid("firstName")}
                />
                <FieldError errors={errors.firstName} />
              </Field>
              <Field data-invalid={invalid("lastName")}>
                <FieldLabel htmlFor="lastName">Last name</FieldLabel>
                <Input
                  id="lastName"
                  name="lastName"
                  autoComplete="family-name"
                  aria-invalid={invalid("lastName")}
                />
                <FieldError errors={errors.lastName} />
              </Field>
            </div>
            <Field data-invalid={invalid("email")}>
              <FieldLabel htmlFor="email">Work email</FieldLabel>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                aria-invalid={invalid("email")}
              />
              <FieldError errors={errors.email} />
            </Field>
            <Field data-invalid={invalid("password")}>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                aria-invalid={invalid("password")}
              />
              <FieldDescription>At least 8 characters.</FieldDescription>
              <FieldError errors={errors.password} />
            </Field>
            <Button type="submit" disabled={pending} className="w-full">
              {pending && <Loader2Icon className="animate-spin" />}
              Create workspace
            </Button>
            <p className="text-muted-foreground text-center text-sm">
              Already have an account?{" "}
              <Link href="/login" className="text-foreground underline underline-offset-4">
                Sign in
              </Link>
            </p>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
