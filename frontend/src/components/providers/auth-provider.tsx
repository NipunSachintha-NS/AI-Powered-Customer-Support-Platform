"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { api, onSessionChange, refreshSession, setAccessToken } from "@/lib/api"
import type { AuthResponse, User } from "@/types/auth"
import type { LoginValues, RegisterValues } from "@/lib/validation/auth"

type AuthStatus = "loading" | "authenticated" | "unauthenticated"

interface AuthContextValue {
  user: User | null
  status: AuthStatus
  login: (values: LoginValues) => Promise<User>
  /** With the ID token from Google's button. Customers only. */
  loginWithGoogle: (credential: string) => Promise<User>
  register: (values: RegisterValues) => Promise<User>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [status, setStatus] = useState<AuthStatus>("loading")
  const queryClient = useQueryClient()

  const applySession = useCallback(
    (session: AuthResponse | null) => {
      // Never show one user's cached data to the next person on this browser
      if (!session) queryClient.clear()
      setAccessToken(session?.accessToken ?? null)
      setUser(session?.user ?? null)
      setStatus(session ? "authenticated" : "unauthenticated")
    },
    [queryClient]
  )

  // Restore the session on page load from the httpOnly refresh cookie,
  // and follow refreshes / forced sign-outs triggered by API calls.
  useEffect(() => {
    const unsubscribe = onSessionChange(applySession)
    void refreshSession()
    return () => {
      unsubscribe()
    }
  }, [applySession])

  // Refresh the access token shortly before it expires
  useEffect(() => {
    if (status !== "authenticated") return
    const timer = setInterval(() => void refreshSession(), 10 * 60 * 1000)
    return () => clearInterval(timer)
  }, [status])

  const login = useCallback(
    async (values: LoginValues) => {
      const session = await api<AuthResponse>("/auth/login", { method: "POST", body: values })
      applySession(session)
      return session.user
    },
    [applySession]
  )

  const loginWithGoogle = useCallback(
    async (credential: string) => {
      const session = await api<AuthResponse>("/auth/google", { method: "POST", body: { credential } })
      applySession(session)
      return session.user
    },
    [applySession]
  )

  const register = useCallback(
    async (values: RegisterValues) => {
      const session = await api<AuthResponse>("/auth/register", { method: "POST", body: values })
      applySession(session)
      return session.user
    },
    [applySession]
  )

  const logout = useCallback(async () => {
    try {
      await api<void>("/auth/logout", { method: "POST" })
    } finally {
      applySession(null)
    }
  }, [applySession])

  const value = useMemo(
    () => ({ user, status, login, loginWithGoogle, register, logout }),
    [user, status, login, loginWithGoogle, register, logout]
  )

  return <AuthContext value={value}>{children}</AuthContext>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>")
  return context
}
