"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Loader2Icon } from "lucide-react"
import { toast } from "sonner"
import { z } from "zod"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api, ApiError } from "@/lib/api"
import { roleLabels } from "@/lib/format"
import { queryKeys } from "@/lib/queries"
import { fieldErrors } from "@/lib/validation/form"
import type { Role } from "@/types/auth"
import type { OrgUser } from "@/types/api"

const name = z.string().trim().min(1, "Required").max(50, "Keep it under 50 characters")
const userSchema = z.object({
  firstName: name,
  lastName: name,
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
})

interface AddUserDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Roles the signed-in user may give out. */
  roles: Role[]
}

export function AddUserDialog({ open, onOpenChange, roles }: AddUserDialogProps) {
  const queryClient = useQueryClient()
  const [role, setRole] = useState<Role>(roles.includes("AGENT") ? "AGENT" : roles[0]!)
  const [errors, setErrors] = useState<Record<string, { message: string }[]>>({})

  const create = useMutation({
    mutationFn: (body: z.infer<typeof userSchema> & { role: Role }) =>
      api<OrgUser>("/users", { method: "POST", body }),
    onSuccess: (user) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.users })
      toast.success(`${user.firstName} can now sign in as ${roleLabels[user.role].toLowerCase()}`)
      onOpenChange(false)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setErrors({ email: [{ message: "This email is already registered" }] })
      }
    },
  })

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = userSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)))
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    create.mutate({ ...parsed.data, role })
  }

  const roleItems = Object.fromEntries(roles.map((r) => [r, roleLabels[r]]))
  const fieldProps = (field: string) => ({
    id: `user-${field}`,
    name: field,
    "aria-invalid": !!errors[field]?.length,
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) {
          setErrors({})
          create.reset()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a user</DialogTitle>
          <DialogDescription>
            They can sign in right away with this email and password. Ask them to change the password
            after their first sign-in.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup>
            {create.error && !(create.error instanceof ApiError && create.error.status === 409) && (
              <Alert variant="destructive">
                <AlertDescription>
                  {create.error instanceof ApiError ? create.error.message : "Could not create the user"}
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!errors.firstName?.length}>
                <FieldLabel htmlFor="user-firstName">First name</FieldLabel>
                <Input {...fieldProps("firstName")} autoComplete="off" />
                <FieldError errors={errors.firstName} />
              </Field>
              <Field data-invalid={!!errors.lastName?.length}>
                <FieldLabel htmlFor="user-lastName">Last name</FieldLabel>
                <Input {...fieldProps("lastName")} autoComplete="off" />
                <FieldError errors={errors.lastName} />
              </Field>
            </div>
            <Field data-invalid={!!errors.email?.length}>
              <FieldLabel htmlFor="user-email">Email</FieldLabel>
              <Input {...fieldProps("email")} type="email" autoComplete="off" />
              <FieldError errors={errors.email} />
            </Field>
            <Field>
              <FieldLabel>Role</FieldLabel>
              <Select items={roleItems} value={role} onValueChange={(value) => value && setRole(value as Role)}>
                <SelectTrigger className="w-full" aria-label="Role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {roleLabels[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field data-invalid={!!errors.password?.length}>
              <FieldLabel htmlFor="user-password">Temporary password</FieldLabel>
              <Input {...fieldProps("password")} type="password" autoComplete="new-password" />
              <FieldDescription>At least 8 characters.</FieldDescription>
              <FieldError errors={errors.password} />
            </Field>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <Loader2Icon className="animate-spin" />}
                Add user
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}
