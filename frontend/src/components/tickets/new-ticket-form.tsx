"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Loader2Icon } from "lucide-react"
import { toast } from "sonner"
import { z } from "zod"
import { useAuth } from "@/components/providers/auth-provider"
import { SuggestedArticles } from "@/components/knowledge/suggested-articles"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import { fullName, isManager, priorityLabels } from "@/lib/format"
import { queryKeys, useStaff, useTeams } from "@/lib/queries"
import { fieldErrors } from "@/lib/validation/form"
import type { OrgUser, Ticket, TicketPriority } from "@/types/api"
import { CustomerPicker } from "./customer-picker"

const ticketSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(3, "Subject must be at least 3 characters")
    .max(200, "Keep the subject under 200 characters"),
  description: z
    .string()
    .trim()
    .min(1, "Describe the problem")
    .max(10_000, "Keep the description under 10,000 characters"),
})

const NONE = "none"

export function NewTicketForm() {
  const { user } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()
  const manager = !!user && isManager(user.role)

  const [customer, setCustomer] = useState<OrgUser | null>(null)
  const [priority, setPriority] = useState<TicketPriority>("MEDIUM")
  const [teamId, setTeamId] = useState(NONE)
  const [assigneeId, setAssigneeId] = useState(NONE)
  const [errors, setErrors] = useState<Record<string, { message: string }[]>>({})
  // Prefilled from the help center assistant, with what the customer already asked
  const searchParams = useSearchParams()
  const prefill = {
    subject: searchParams.get("subject") ?? "",
    description: searchParams.get("description") ?? "",
  }
  const [subject, setSubject] = useState(prefill.subject)

  const teams = useTeams(manager)
  const staff = useStaff(manager)

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Ticket>("/tickets", { method: "POST", body }),
    onSuccess: (ticket) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tickets })
      toast.success(`Ticket #${ticket.number} created`)
      router.push(`/tickets/${ticket.id}`)
    },
  })

  /** A field's error disappears as soon as the user edits it. */
  function clearError(name: string) {
    if (!errors[name]) return
    setErrors((current) => {
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = ticketSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)))
    const nextErrors = parsed.success ? {} : fieldErrors(parsed.error)
    if (manager && !customer) nextErrors.customer = [{ message: "Choose the customer this ticket is for" }]
    setErrors(nextErrors)
    if (!parsed.success || Object.keys(nextErrors).length > 0) return

    create.mutate({
      ...parsed.data,
      ...(manager && {
        customerId: customer?.id,
        priority,
        teamId: teamId === NONE ? undefined : teamId,
        assigneeId: assigneeId === NONE ? undefined : assigneeId,
      }),
    })
  }

  const teamItems = { [NONE]: "No team", ...Object.fromEntries((teams.data ?? []).map((t) => [t.id, t.name])) }
  const staffItems = {
    [NONE]: "Unassigned",
    ...Object.fromEntries((staff.data ?? []).map((s) => [s.id, fullName(s)])),
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader
        title="New ticket"
        description={
          manager
            ? "Open a ticket on behalf of a customer."
            : "Tell us what's going on and our team will get back to you."
        }
      />
      <Card>
        <CardContent>
          <form
            onSubmit={onSubmit}
            onChange={(e) => {
              const field = e.target as EventTarget
              if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
                clearError(field.name)
              }
            }}
            noValidate
          >
            <FieldGroup>
              {create.error && (
                <Alert variant="destructive">
                  <AlertDescription>
                    {create.error instanceof ApiError
                      ? create.error.message
                      : "Could not reach the server. Please try again."}
                  </AlertDescription>
                </Alert>
              )}

              {manager && (
                <Field data-invalid={!!errors.customer?.length}>
                  <FieldLabel htmlFor="customer">Customer</FieldLabel>
                  <CustomerPicker
                    value={customer}
                    onChange={(value) => {
                      setCustomer(value)
                      clearError("customer")
                    }}
                    invalid={!!errors.customer?.length}
                  />
                  <FieldError errors={errors.customer} />
                </Field>
              )}

              <Field data-invalid={!!errors.subject?.length}>
                <FieldLabel htmlFor="subject">Subject</FieldLabel>
                <Input
                  id="subject"
                  name="subject"
                  placeholder="e.g. I was charged twice this month"
                  aria-invalid={!!errors.subject?.length}
                  maxLength={200}
                  defaultValue={prefill.subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
                <FieldError errors={errors.subject} />
              </Field>

              {user?.role === "CUSTOMER" && <SuggestedArticles text={subject} />}

              <Field data-invalid={!!errors.description?.length}>
                <FieldLabel htmlFor="description">Description</FieldLabel>
                <Textarea
                  id="description"
                  name="description"
                  rows={7}
                  defaultValue={prefill.description}
                  placeholder="What happened, what you expected, and any order numbers or error messages."
                  aria-invalid={!!errors.description?.length}
                />
                <FieldDescription>The more detail you give, the faster we can help.</FieldDescription>
                <FieldError errors={errors.description} />
              </Field>

              {manager && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field>
                    <FieldLabel>Priority</FieldLabel>
                    <Select
                      items={priorityLabels}
                      value={priority}
                      onValueChange={(value) => value && setPriority(value as TicketPriority)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(priorityLabels).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>Team</FieldLabel>
                    <Select items={teamItems} value={teamId} onValueChange={(value) => setTeamId(value ?? NONE)}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(teamItems).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>Assignee</FieldLabel>
                    <Select
                      items={staffItems}
                      value={assigneeId}
                      onValueChange={(value) => setAssigneeId(value ?? NONE)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(staffItems).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <Button variant="outline" nativeButton={false} render={<Link href="/tickets" />}>
                  Cancel
                </Button>
                <Button type="submit" disabled={create.isPending}>
                  {create.isPending && <Loader2Icon className="animate-spin" />}
                  Create ticket
                </Button>
              </div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
