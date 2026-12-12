"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Loader2Icon, MoreHorizontalIcon, SearchIcon, UserPlusIcon, UsersIcon } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/components/providers/auth-provider"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { api, ApiError } from "@/lib/api"
import { fullName, roleLabels, timeAgo } from "@/lib/format"
import { queryKeys, useUserList, type UserFilters } from "@/lib/queries"
import type { Role, User } from "@/types/auth"
import type { OrgUser } from "@/types/api"
import { AddUserDialog } from "./add-user-dialog"

const ALL_ROLES: Role[] = ["ADMIN", "MANAGER", "AGENT", "CUSTOMER"]
/** Same rule as the API: managers manage agents and customers, admins manage everyone. */
const manageableRoles = (actor: User): Role[] =>
  actor.role === "ADMIN" ? ALL_ROLES : ["AGENT", "CUSTOMER"]

const roleFilterItems = { all: "All roles", ...roleLabels }
const statusItems = { true: "Active", false: "Inactive", all: "Everyone" }

export function UserList() {
  const { user } = useAuth()
  const [role, setRole] = useState("all")
  const [status, setStatus] = useState("true")
  const [search, setSearch] = useState("")
  const term = useDebouncedValue(search.trim())
  const [adding, setAdding] = useState(false)

  const filters: UserFilters = {
    role: role === "all" ? undefined : (role as Role),
    isActive: status === "all" ? undefined : (status as "true" | "false"),
    search: term || undefined,
  }
  const users = useUserList(filters)
  if (!user) return null

  const rows = users.data?.pages.flatMap((page) => page.data) ?? []
  const roles = manageableRoles(user)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Users"
        description="Everyone in your organization: staff and customers."
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlusIcon />
            Add user
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or email"
            aria-label="Search users"
            className="pl-8"
          />
        </div>
        <Select items={roleFilterItems} value={role} onValueChange={(v) => setRole(v ?? "all")}>
          <SelectTrigger className="sm:w-40" aria-label="Role filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(roleFilterItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select items={statusItems} value={status} onValueChange={(v) => setStatus(v ?? "true")}>
          <SelectTrigger className="sm:w-36" aria-label="Status filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(statusItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {users.error ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load users: {users.error.message}</AlertDescription>
        </Alert>
      ) : users.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : rows.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-lg border border-dashed py-16 text-center">
          <UsersIcon className="size-8" />
          <p className="text-foreground font-medium">No users match these filters</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead className="hidden md:table-cell">Joined</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <UserRow key={row.id} row={row} actor={user} roles={roles} />
                ))}
              </TableBody>
            </Table>
          </div>
          {users.hasNextPage && (
            <Button
              variant="outline"
              className="self-center"
              onClick={() => users.fetchNextPage()}
              disabled={users.isFetchingNextPage}
            >
              {users.isFetchingNextPage && <Loader2Icon className="animate-spin" />}
              Load more
            </Button>
          )}
        </div>
      )}

      <AddUserDialog open={adding} onOpenChange={setAdding} roles={roles} />
    </div>
  )
}

function UserRow({ row, actor, roles }: { row: OrgUser; actor: User; roles: Role[] }) {
  const queryClient = useQueryClient()
  const isSelf = row.id === actor.id
  const canManage = !isSelf && roles.includes(row.role)

  const update = useMutation({
    mutationFn: (patch: { role?: Role; isActive?: boolean }) =>
      api<OrgUser>(`/users/${row.id}`, { method: "PATCH", body: patch }),
    onSuccess: (updated, patch) => {
      toast.success(
        patch.role
          ? `${fullName(updated)} is now ${roleLabels[updated.role].toLowerCase()}`
          : updated.isActive
            ? `${fullName(updated)} was reactivated`
            : `${fullName(updated)} was deactivated and signed out`
      )
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not update the user"),
    // Role changes affect team membership and assignee lists too
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.users }),
        queryClient.invalidateQueries({ queryKey: queryKeys.teams }),
      ]),
  })

  return (
    <TableRow className={row.isActive ? "" : "opacity-60"}>
      <TableCell className="max-w-0">
        <p className="truncate font-medium">
          {fullName(row)}
          {isSelf && (
            <Badge variant="outline" className="ml-2">
              You
            </Badge>
          )}
        </p>
        <p className="text-muted-foreground truncate text-xs">{row.email}</p>
      </TableCell>
      <TableCell>
        <Badge variant={row.role === "CUSTOMER" ? "outline" : "secondary"}>{roleLabels[row.role]}</Badge>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        {row.isActive ? (
          <span className="flex items-center gap-1.5 text-sm">
            <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden /> Active
          </span>
        ) : (
          <span className="text-muted-foreground text-sm">Inactive</span>
        )}
      </TableCell>
      <TableCell className="text-muted-foreground hidden md:table-cell">{timeAgo(row.createdAt)}</TableCell>
      <TableCell>
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${fullName(row)}`} />}
            >
              {update.isPending ? <Loader2Icon className="animate-spin" /> : <MoreHorizontalIcon />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Role</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={row.role}
                  onValueChange={(value) => value !== row.role && update.mutate({ role: value as Role })}
                >
                  {roles.map((r) => (
                    // Radio items keep the menu open by default; picking a role is a final action
                    <DropdownMenuRadioItem key={r} value={r} closeOnClick>
                      {roleLabels[r]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              {row.isActive ? (
                <DropdownMenuItem variant="destructive" onClick={() => update.mutate({ isActive: false })}>
                  Deactivate
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => update.mutate({ isActive: true })}>Reactivate</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </TableCell>
    </TableRow>
  )
}
