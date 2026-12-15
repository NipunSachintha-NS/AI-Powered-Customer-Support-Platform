"use client"

import { ThemeProvider as NextThemesProvider } from "next-themes"

/**
 * Light, dark, or the device's setting (the default). The choice is kept in
 * localStorage, and an inline script puts the class on <html> before the first
 * paint, so a dark page never flashes white while it loads.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      // The script only has a job in the server's HTML. React warns about
      // executable scripts it renders in the browser, where they never run.
      scriptProps={{ type: typeof window === "undefined" ? "text/javascript" : "text/plain" }}
    >
      {children}
    </NextThemesProvider>
  )
}
