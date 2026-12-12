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
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import { queryKeys } from "@/lib/queries"
import { fieldErrors } from "@/lib/validation/form"
import type { Team } from "@/types/api"

const teamSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(60, "Keep it under 60 characters"),
  description: z.string().trim().max(500, "Keep it under 500 characters"),
})

interface TeamFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Edit this team; create a new one when omitted. */
  team?: Pick<Team, "id" | "name" | "description">
  onSaved?: (team: Team) => void
}

export function TeamFormDialog({ open, onOpenChange, team, onSaved }: TeamFormDialogProps) {
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState<Record<string, { message: string }[]>>({})

  const save = useMutation({
    mutationFn: (body: z.infer<typeof teamSchema>) =>
      team
        ? api<Team>(`/teams/${team.id}`, { method: "PATCH", body })
        : api<Team>("/teams", { method: "POST", body }),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams })
      toast.success(team ? "Team updated" : `Team "${saved.name}" created`)
      onOpenChange(false)
      onSaved?.(saved)
    },
  })

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = teamSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)))
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    save.mutate(parsed.data)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) {
          setErrors({})
          save.reset()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{team ? "Edit team" : "New team"}</DialogTitle>
          <DialogDescription>
            Teams group agents by skill, like Billing or Technical support. Tickets can be routed to a team.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup>
            {save.error && (
              <Alert variant="destructive">
                <AlertDescription>
                  {save.error instanceof ApiError ? save.error.message : "Could not save the team"}
                </AlertDescription>
              </Alert>
            )}
            <Field data-invalid={!!errors.name?.length}>
              <FieldLabel htmlFor="team-name">Name</FieldLabel>
              <Input
                id="team-name"
                name="name"
                defaultValue={team?.name}
                placeholder="e.g. Billing"
                aria-invalid={!!errors.name?.length}
                autoFocus
              />
              <FieldError errors={errors.name} />
            </Field>
            <Field data-invalid={!!errors.description?.length}>
              <FieldLabel htmlFor="team-description">Description</FieldLabel>
              <Textarea
                id="team-description"
                name="description"
                defaultValue={team?.description ?? ""}
                placeholder="What does this team handle? (optional)"
                rows={3}
              />
              <FieldError errors={errors.description} />
            </Field>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending && <Loader2Icon className="animate-spin" />}
                {team ? "Save changes" : "Create team"}
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}
