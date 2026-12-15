import type { AuthResponse } from "@/types/auth"
import { readNdjson } from "./ndjson"

/** Absolute in development; just a path ("/api") where one proxy serves both, as in deploy/. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api"

/** Error thrown for any non-2xx API response, carrying the server's message. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details: string[] = []
  ) {
    super(message)
    this.name = "ApiError"
  }
}

/** What to tell staff when a request for AI-written text fails. */
export function aiErrorMessage(error: Error): string {
  if (!(error instanceof ApiError)) return "Could not reach the server. Please try again."
  if (error.status === 429) return "Too many AI requests in a short time. Wait a minute and try again."
  if (error.status === 502) return "The AI answer couldn't be used. Please try again."
  return error.message
}

/**
 * The access token lives only in memory (never localStorage), so an XSS bug
 * can't read a long-lived credential. The refresh token is an httpOnly cookie
 * the browser sends to /api/auth automatically.
 */
let accessToken: string | null = null
let refreshInFlight: Promise<AuthResponse | null> | null = null
const listeners = new Set<(session: AuthResponse | null) => void>()

/**
 * Non-secret hint that a refresh cookie probably exists (the cookie itself is
 * httpOnly, so JavaScript can't see it). Lets first-time visitors skip a
 * pointless /auth/refresh call on every page load.
 */
const SESSION_HINT_KEY = "resolveai.hasSession"

function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === "1"
  } catch {
    return false
  }
}

/** The current access token, for the WebSocket handshake. */
export const getAccessToken = () => accessToken

export function setAccessToken(token: string | null) {
  accessToken = token
  try {
    if (token) localStorage.setItem(SESSION_HINT_KEY, "1")
    else localStorage.removeItem(SESSION_HINT_KEY)
  } catch {
    // Storage unavailable (private mode): we just refresh every time
  }
}

/** Lets the auth provider hear about refreshes and forced sign-outs. */
export function onSessionChange(listener: (s: AuthResponse | null) => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Exchanges the refresh cookie for a new access token. Single-flight: parallel
 * callers share one request, because the server rotates the refresh token
 * on each use and treats a replay as a possible theft.
 */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshInFlight ??= (async () => {
    try {
      // Never signed in on this browser: nothing to refresh
      if (!hasSessionHint()) {
        await Promise.resolve()
        listeners.forEach((l) => l(null))
        return null
      }
      let res = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
      })
      // 409: another tab rotated the token a moment ago; its new cookie is set now
      if (res.status === 409) {
        res = await fetch(`${API_URL}/auth/refresh`, {
          method: "POST",
          credentials: "include",
        })
      }
      const session = res.ok ? ((await res.json()) as AuthResponse) : null
      setAccessToken(session?.accessToken ?? null)
      listeners.forEach((l) => l(session))
      return session
    } catch {
      return null
    } finally {
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown
  /** Internal: prevents an endless refresh loop. */
  retried?: boolean
}

/** fetch wrapper: JSON in/out, bearer token, one automatic refresh on 401. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await request(path, options)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/**
 * Like api(), for an endpoint that sends events while it works, one JSON value
 * per line. Throws an ApiError if it fails before the first one, and any other
 * error if the connection breaks later.
 */
export async function* apiStream<T>(path: string, options: RequestOptions = {}): AsyncGenerator<T> {
  const res = await request(path, options)
  if (res.body) yield* readNdjson<T>(res.body)
}

async function request(path: string, options: RequestOptions): Promise<Response> {
  const { body, retried, headers, ...init } = options
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  const isAuthRoute = path.startsWith("/auth/")
  if (res.status === 401 && !retried && !isAuthRoute && accessToken) {
    const session = await refreshSession()
    if (session) return request(path, { ...options, retried: true })
  }

  if (!res.ok) throw await toApiError(res)
  return res
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as { message?: string | string[] }
    if (Array.isArray(data.message)) {
      return new ApiError(res.status, data.message[0] ?? res.statusText, data.message)
    }
    return new ApiError(res.status, data.message ?? res.statusText)
  } catch {
    return new ApiError(res.status, res.statusText)
  }
}
