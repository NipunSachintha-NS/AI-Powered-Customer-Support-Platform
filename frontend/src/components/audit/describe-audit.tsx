import Link from "next/link"
import { roleLabels } from "@/lib/format"
import type { Role } from "@/types/auth"
import type { AuditAction, AuditLogEntry } from "@/types/api"

export const auditActionLabels: Record<AuditAction, string> = {
  ORGANIZATION_CREATED: "Organization created",
  LOGIN_SUCCEEDED: "Signed in",
  LOGIN_FAILED: "Failed sign-in",
  SESSION_REUSE_DETECTED: "Stolen session suspected",
  PASSWORD_CHANGED: "Password changed",
  USER_CREATED: "User added",
  USER_UPDATED: "User renamed",
  USER_ROLE_CHANGED: "Role changed",
  USER_DEACTIVATED: "User deactivated",
  USER_REACTIVATED: "User reactivated",
  TEAM_CREATED: "Team created",
  TEAM_UPDATED: "Team changed",
  TEAM_DELETED: "Team deleted",
  TEAM_MEMBER_ADDED: "Team member added",
  TEAM_MEMBER_REMOVED: "Team member removed",
  ARTICLE_PUBLISHED: "Article published",
  ARTICLE_UPDATED: "Published article edited",
  ARTICLE_UNPUBLISHED: "Article unpublished",
  ARTICLE_DELETED: "Article deleted",
}

/** Actions grouped for the filter menu. */
export const auditActionGroups: { label: string; actions: AuditAction[] }[] = [
  {
    label: "Security",
    actions: ["LOGIN_SUCCEEDED", "LOGIN_FAILED", "SESSION_REUSE_DETECTED", "PASSWORD_CHANGED"],
  },
  {
    label: "People",
    actions: ["USER_CREATED", "USER_UPDATED", "USER_ROLE_CHANGED", "USER_DEACTIVATED", "USER_REACTIVATED"],
  },
  {
    label: "Teams",
    actions: ["TEAM_CREATED", "TEAM_UPDATED", "TEAM_DELETED", "TEAM_MEMBER_ADDED", "TEAM_MEMBER_REMOVED"],
  },
  {
    label: "Knowledge base",
    actions: ["ARTICLE_PUBLISHED", "ARTICLE_UPDATED", "ARTICLE_UNPUBLISHED", "ARTICLE_DELETED"],
  },
  { label: "Organization", actions: ["ORGANIZATION_CREATED"] },
]

/** Entries an admin should look at: someone may be attacking an account. */
const loginFailures: Record<string, string> = {
  inactive: "the account is deactivated",
  "google-staff": "staff can't use Google sign-in",
  "google-mismatch": "a different Google account is linked",
}

export const isWarning = (action: AuditAction) => action === "LOGIN_FAILED" || action === "SESSION_REUSE_DETECTED"

const str = (value: unknown): string | null => (typeof value === "string" ? value : null)
const num = (value: unknown): number => (typeof value === "number" ? value : 0)
const role = (value: unknown): string => roleLabels[value as Role] ?? String(value)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/**
 * One sentence describing the entry, e.g. "Changed the role of
 * grace@acme.example from Agent to Manager", or null when the action's label
 * says it all. The metadata is checked field by field: it's JSON.
 */
export function describeAudit(entry: AuditLogEntry): React.ReactNode {
  const meta = entry.metadata ?? {}
  const label = entry.target?.label ?? "(unknown)"
  const subject = <strong className="font-medium">{label}</strong>

  switch (entry.action) {
    case "ORGANIZATION_CREATED":
      return <>Created the organization {subject}</>
    case "LOGIN_SUCCEEDED":
      return meta.method === "google" ? <>With Google</> : null
    case "LOGIN_FAILED":
      return (
        <>
          Failed sign-in as {subject}:{" "}
          {typeof meta.reason === "string" ? (loginFailures[meta.reason] ?? "wrong password") : "wrong password"}
        </>
      )
    case "SESSION_REUSE_DETECTED":
      return (
        <>
          A used sign-in token for {subject} was presented again, so someone may have copied it. That session was
          signed out.
        </>
      )
    case "PASSWORD_CHANGED":
      return <>Changed their password and signed out their other sessions</>
    case "USER_CREATED":
      return (
        <>
          Added {subject} as {role(meta.role).toLowerCase()}
        </>
      )
    case "USER_UPDATED":
      return (
        <>
          Renamed {subject} from {str(meta.from)} to {str(meta.to)}
        </>
      )
    case "USER_ROLE_CHANGED": {
      const released = num(meta.ticketsReleased)
      return (
        <>
          Changed the role of {subject} from {role(meta.from)} to {role(meta.to)}
          {released > 0 && `, returning ${plural(released, "ticket")} to the queue`}
        </>
      )
    }
    case "USER_DEACTIVATED": {
      const released = num(meta.ticketsReleased)
      return (
        <>
          Deactivated {subject}
          {released > 0 && ` and returned ${plural(released, "ticket")} to the queue`}
        </>
      )
    }
    case "USER_REACTIVATED":
      return <>Reactivated {subject}</>
    case "TEAM_CREATED":
      return <>Created the team {subject}</>
    case "TEAM_UPDATED": {
      const name = meta.name as { from?: unknown; to?: unknown } | undefined
      if (name) {
        return (
          <>
            Renamed the team {str(name.from)} to {subject}
            {meta.description !== undefined && " and changed its description"}
          </>
        )
      }
      return <>Changed the description of the team {subject}</>
    }
    case "TEAM_DELETED": {
      const unrouted = num(meta.ticketsUnrouted)
      return (
        <>
          Deleted the team {subject}
          {unrouted > 0 && ` (${plural(unrouted, "ticket")} no longer routed to it)`}
        </>
      )
    }
    case "TEAM_MEMBER_ADDED":
    case "TEAM_MEMBER_REMOVED": {
      const member = meta.member as { name?: unknown } | undefined
      const name = str(member?.name) ?? "someone"
      return entry.action === "TEAM_MEMBER_ADDED" ? (
        <>
          Added {name} to the team {subject}
        </>
      ) : (
        <>
          Removed {name} from the team {subject}
        </>
      )
    }
    case "ARTICLE_PUBLISHED":
      return <>Published the article {articleLink(entry, label)}</>
    case "ARTICLE_UPDATED": {
      const fields = Array.isArray(meta.fields) ? meta.fields.filter((f) => typeof f === "string") : []
      return (
        <>
          Edited the {fields.length > 0 ? fields.join(" and ") : "text"} of the published article{" "}
          {articleLink(entry, label)}
          {str(meta.from) && ` (was "${str(meta.from)}")`}
        </>
      )
    }
    case "ARTICLE_UNPUBLISHED":
      return <>Unpublished the article {articleLink(entry, label)}</>
    case "ARTICLE_DELETED":
      return <>Deleted the article {subject}</>
  }
}

function articleLink(entry: AuditLogEntry, label: string) {
  if (!entry.target) return label
  return (
    <Link href={`/knowledge/${entry.target.id}`} className="font-medium underline-offset-4 hover:underline">
      {label}
    </Link>
  )
}

/** "Chrome on Windows" from a user agent string, or null if unrecognised. */
export function describeUserAgent(ua: string | null): string | null {
  if (!ua) return null
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : null
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null
  if (browser && os) return `${browser} on ${os}`
  return browser ?? os
}
