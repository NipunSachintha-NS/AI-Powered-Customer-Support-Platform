import { AuthGate } from "@/components/auth/auth-gate"
import { AppSidebar } from "@/components/layout/app-sidebar"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"

export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    <AuthGate require="authenticated">
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <header className="bg-background/95 sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b px-4 backdrop-blur">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-center" />
            <span className="text-muted-foreground text-sm">ResolveAI</span>
          </header>
          <div className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </AuthGate>
  )
}
