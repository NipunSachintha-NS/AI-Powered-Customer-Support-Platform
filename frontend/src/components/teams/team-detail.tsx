"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeftIcon,
  Loader2Icon,
  PencilIcon,
  SearchXIcon,
  Trash2Icon,
  UserMinusIcon,
  UserPlusIcon,
} from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/components/providers/auth-provider"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { LinkButton } from "@/components/ui/link-button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, ApiError } from "@/lib/api"
import { fullName, isManager, roleLabels, timeAgo } from "@/lib/format"
import { queryKeys, useStaff, useTeam } from "@/lib/queries"
import { TeamFormDialog } from "./team-form-dialog"

export function TeamDetail({ id }: { id: string }) {
  const { user } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()
  const team = useTeam(id)
  const manager = !!user && isManager(user.role)
  const staff = useStaff(manager)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [newMember, setNewMember] = useState<string | null>(null)

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.team(id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.teams, exact: true }),
    ])
  const onError = (error: Error) => toast.error(error instanceof ApiError ? error.message : "Something went wrong")

  const addMember = useMutation({
    mutationFn: (userId: string) => api<void>(`/teams/${id}/members/${userId}`, { method: "PUT" }),
    onSuccess: () => {
      setNewMember(null)
      toast.success("Member added")
    },
    onError,
    onSettled: refresh,
  })
  const removeMember = useMutation({
    mutationFn: (userId: string) => api<void>(`/teams/${id}/members/${userId}`, { method: "DELETE" }),
    onSuccess: () => toast.success("Member removed"),
    onError,
    onSettled: refresh,
  })
  const deleteTeam = useMutation({
    mutationFn: () => api<void>(`/teams/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Team deleted")
      router.replace("/teams")
      // Only the list: refetching this (deleted) team would just 404
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams, exact: true })
      // Tickets routed to this team are now team-less
      void queryClient.invalidateQueries({ queryKey: queryKeys.tickets })
    },
    onError,
  })

  if (!user) return null
  if (team.error) {
    if (team.error instanceof ApiError && (team.error.status === 404 || team.error.status === 400)) {
      return (
        <div className="text-muted-foreground flex flex-col items-center gap-3 py-20 text-center">
          <SearchXIcon className="size-8" />
          <p className="text-foreground font-medium">Team not found</p>
          <LinkButton variant="outline" href="/teams">
            Back to teams
          </LinkButton>
        </div>
      )
    }
    return (
      <Alert variant="destructive">
        <AlertDescription>Could not load the team: {team.error.message}</AlertDescription>
      </Alert>
    )
  }
  if (team.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  const data = team.data
  const memberIds = new Set(data.members.map((m) => m.id))
  const candidates = (staff.data ?? []).filter((s) => !memberIds.has(s.id))
  const candidateItems = Object.fromEntries(
    candidates.map((s) => [s.id, `${fullName(s)} · ${roleLabels[s.role]}`])
  )

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/teams"
        className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm"
      >
        <ArrowLeftIcon className="size-4" />
        Teams
      </Link>
      <PageHeader
        title={data.name}
        description={data.description ?? "No description"}
        actions={
          manager && (
            <>
              <Button variant="outline" onClick={() => setEditing(true)}>
                <PencilIcon />
                Edit
              </Button>
              <Button variant="destructive" onClick={() => setDeleting(true)}>
                <Trash2Icon />
                Delete
              </Button>
            </>
          )
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>
            Members <span className="text-muted-foreground font-normal">({data.members.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {manager && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                items={candidateItems}
                value={newMember}
                onValueChange={(value) => setNewMember(value)}
                disabled={candidates.length === 0}
              >
                <SelectTrigger className="sm:w-80" aria-label="Staff member to add">
                  <SelectValue
                    placeholder={
                      staff.isPending
                        ? "Loading staff…"
                        : candidates.length === 0
                          ? "Everyone is already in this team"
                          : "Choose a staff member"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {candidateItems[s.id]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                disabled={!newMember || addMember.isPending}
                onClick={() => newMember && addMember.mutate(newMember)}
              >
                {addMember.isPending ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />}
                Add member
              </Button>
            </div>
          )}

          {data.members.length === 0 ? (
            <p className="text-muted-foreground py-6 text-center text-sm">This team has no members yet.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead className="hidden sm:table-cell">Joined</TableHead>
                    {manager && <TableHead className="w-0" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.members.map((member) => (
                    <TableRow key={member.id}>
                      <TableCell className="max-w-0">
                        <p className="truncate font-medium">
                          {fullName(member)}
                          {!member.isActive && (
                            <Badge variant="outline" className="ml-2">
                              Inactive
                            </Badge>
                          )}
                        </p>
                        <p className="text-muted-foreground truncate text-xs">{member.email}</p>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{roleLabels[member.role]}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground hidden sm:table-cell">
                        {timeAgo(member.joinedAt)}
                      </TableCell>
                      {manager && (
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove ${fullName(member)}`}
                            disabled={removeMember.isPending}
                            onClick={() => removeMember.mutate(member.id)}
                          >
                            <UserMinusIcon />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <TeamFormDialog open={editing} onOpenChange={setEditing} team={data} />

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {data.name}?</DialogTitle>
            <DialogDescription>
              Members keep their accounts, and tickets routed to this team stay open without a team. This
              can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button variant="destructive" disabled={deleteTeam.isPending} onClick={() => deleteTeam.mutate()}>
              {deleteTeam.isPending && <Loader2Icon className="animate-spin" />}
              Delete team
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
