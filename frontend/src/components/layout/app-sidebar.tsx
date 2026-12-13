"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  BookOpenIcon,
  ChartColumnIcon,
  LayoutDashboardIcon,
  LifeBuoyIcon,
  ScrollTextIcon,
  SparklesIcon,
  TicketIcon,
  UserCogIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { isManager, isStaff } from "@/lib/format"
import type { Role } from "@/types/auth"
import { NavUser } from "./nav-user"

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  visible: (role: Role) => boolean
}

const navItems: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon, visible: () => true },
  { href: "/tickets", label: "Tickets", icon: TicketIcon, visible: () => true },
  { href: "/analytics", label: "Analytics", icon: ChartColumnIcon, visible: isManager },
  { href: "/help", label: "Help center", icon: LifeBuoyIcon, visible: (role) => role === "CUSTOMER" },
  { href: "/knowledge", label: "Knowledge base", icon: BookOpenIcon, visible: isStaff },
  { href: "/teams", label: "Teams", icon: UsersRoundIcon, visible: isStaff },
  { href: "/users", label: "Users", icon: UserCogIcon, visible: isManager },
  { href: "/audit", label: "Audit log", icon: ScrollTextIcon, visible: (role) => role === "ADMIN" },
]

export function AppSidebar() {
  const { user } = useAuth()
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()
  if (!user) return null

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/dashboard" />}>
              <div className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
                <SparklesIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">ResolveAI</span>
                <span className="text-muted-foreground truncate text-xs">Support workspace</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenu>
            {navItems
              .filter((item) => item.visible(user.role))
              .map(({ href, label, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton
                    isActive={pathname === href || pathname.startsWith(`${href}/`)}
                    tooltip={label}
                    render={<Link href={href} onClick={() => setOpenMobile(false)} />}
                  >
                    <Icon />
                    <span>{label === "Tickets" && user.role === "CUSTOMER" ? "My tickets" : label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
