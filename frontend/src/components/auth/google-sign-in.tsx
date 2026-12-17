"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTheme } from "next-themes"
import { api } from "@/lib/api"

/** The parts of Google Identity Services used here. */
interface GoogleIdentity {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void
  renderButton(
    parent: HTMLElement,
    options: {
      theme: "outline" | "filled_black"
      size: "medium"
      text: "continue_with"
      width: number
      locale: string
    }
  ): void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } }
  }
}

let script: Promise<GoogleIdentity> | null = null

/** Loads Google's script once, and only for pages that show the button. */
function loadGoogle(): Promise<GoogleIdentity> {
  script ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const element = document.createElement("script")
    // English like the rest of the app; by default Google picks a language by location
    element.src = "https://accounts.google.com/gsi/client?hl=en"
    element.async = true
    element.onload = () =>
      window.google ? resolve(window.google.accounts.id) : reject(new Error("Google's script did not start"))
    element.onerror = () => reject(new Error("Google's script did not load"))
    document.head.append(element)
  }).catch((error: unknown) => {
    // Blocked or offline: try again next time
    script = null
    throw error
  })
  return script
}

/**
 * Google's own "Continue with Google" button. Shows nothing when the server has
 * no Google client ID, or when an ad blocker stops the script: the password
 * form always works.
 */
export function GoogleSignIn({ onCredential }: { onCredential: (credential: string) => void }) {
  const { data } = useQuery({
    queryKey: ["google-settings"],
    queryFn: () => api<{ clientId: string | null }>("/auth/google"),
    staleTime: Infinity,
    retry: false,
  })
  const clientId = data?.clientId
  const { resolvedTheme } = useTheme()
  const container = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const receive = useEffectEvent(onCredential)

  useEffect(() => {
    if (!clientId) return
    let current = true
    loadGoogle()
      .then((google) => {
        const parent = container.current
        if (!current || !parent) return
        google.initialize({ client_id: clientId, callback: ({ credential }) => current && receive(credential) })
        parent.replaceChildren()
        google.renderButton(parent, {
          theme: resolvedTheme === "dark" ? "filled_black" : "outline",
          // Not large: there Google shows the name and email of whoever used it last
          size: "medium",
          text: "continue_with",
          locale: "en",
          // Google allows 200 to 400 pixels
          width: Math.min(400, Math.max(200, parent.clientWidth)),
        })
      })
      .catch(() => current && setFailed(true))
    return () => {
      current = false
    }
  }, [clientId, resolvedTheme])

  if (!clientId || failed) return null
  return (
    <div className="flex flex-col gap-3">
      <div className="text-muted-foreground flex items-center gap-3 text-xs">
        <span className="bg-border h-px flex-1" />
        or, for customers
        <span className="bg-border h-px flex-1" />
      </div>
      {/* Google draws a white box around its button unless the color scheme matches */}
      <div ref={container} className="flex min-h-8 justify-center [color-scheme:light]" />
    </div>
  )
}
