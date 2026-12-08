import { useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import {
  ActivityIcon,
  AppleIcon,
  BriefcaseIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  DumbbellIcon,
  HomeIcon,
  LogOutIcon,
  MessageSquareIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  PlusIcon,
  SaladIcon,
  SettingsIcon,
  SunIcon,
  UserRoundIcon,
  UsersRoundIcon,
} from "lucide-react"
import type * as React from "react"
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
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar"
import { fileUrl } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { initials, ORG_KIND_LABEL, ROLE_LABEL } from "@/lib/format"
import { canSee, type Section } from "@/lib/permissions"
import { useThreads } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { THEME_LABEL, type ThemeChoice, useTheme } from "@/lib/theme"

type NavItem = { section: Section; to: string; label: string; icon: React.ComponentType<{ className?: string }> }

const MAIN: NavItem[] = [
  { section: "inicio", to: "/", label: "Inicio", icon: HomeIcon },
  { section: "clientes", to: "/clientes", label: "Clientes", icon: UsersRoundIcon },
  { section: "rutinas", to: "/rutinas", label: "Rutinas", icon: DumbbellIcon },
  { section: "ejercicios", to: "/ejercicios", label: "Ejercicios", icon: ActivityIcon },
  { section: "dietas", to: "/dietas", label: "Dietas", icon: SaladIcon },
  { section: "alimentos", to: "/alimentos", label: "Alimentos", icon: AppleIcon },
  { section: "mensajes", to: "/mensajes", label: "Mensajes", icon: MessageSquareIcon },
  { section: "equipo", to: "/equipo", label: "Equipo", icon: BriefcaseIcon },
]
const BOTTOM: NavItem[] = [
  { section: "marca", to: "/marca", label: "Marca", icon: PaletteIcon },
  { section: "ajustes", to: "/ajustes", label: "Ajustes", icon: SettingsIcon },
]

export function navItemsFor(role: Parameters<typeof canSee>[0]) {
  return {
    main: MAIN.filter((i) => canSee(role, i.section)),
    bottom: BOTTOM.filter((i) => canSee(role, i.section)),
  }
}

function OrgBadge({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const logo = fileUrl(logoUrl)
  if (logo)
    return (
      <img
        src={logo}
        alt=""
        data-testid="org-logo"
        className="size-8 shrink-0 rounded-lg border bg-white object-contain"
      />
    )
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-fill font-extrabold text-[13px] text-primary-fill-foreground">
      {initials(name)}
    </span>
  )
}

function OrgSwitcher() {
  const { org, memberships, switchOrg } = useOrg()
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Cambiar de organización"
        className="flex h-[52px] w-full items-center gap-2.5 rounded-xl border bg-background px-2.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <OrgBadge name={org.name} logoUrl={org.brand.logoUrl} />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate font-bold text-[13px]">{org.name}</span>
          <span className="text-muted-foreground text-xs">{ORG_KIND_LABEL[org.kind]}</span>
        </span>
        <ChevronsUpDownIcon className="size-4 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Tus organizaciones</DropdownMenuLabel>
          {memberships.map((m) => (
            <DropdownMenuItem
              key={m.org.id}
              onClick={() => {
                if (m.org.id !== org.id) {
                  switchOrg(m.org.id)
                  navigate({ to: "/" })
                }
                setOpenMobile(false)
              }}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{m.org.name}</span>
                <span className="text-muted-foreground text-xs">{ROLE_LABEL[m.role]}</span>
              </span>
              {m.org.id === org.id ? <CheckIcon className="size-4" aria-label="Activa" /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => navigate({ to: "/crear-organizacion" })}>
          <PlusIcon className="size-4" aria-hidden />
          Crear organización
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function NavList({ items, unread }: { items: NavItem[]; unread: number }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const { setOpenMobile } = useSidebar()
  return (
    <SidebarMenu className="gap-0.5">
      {items.map((item) => {
        const active = item.to === "/" ? pathname === "/" : pathname === item.to || pathname.startsWith(`${item.to}/`)
        const Icon = item.icon
        return (
          <SidebarMenuItem key={item.to}>
            <SidebarMenuButton
              isActive={active}
              className="h-9 rounded-full px-3 text-sm data-active:font-semibold"
              render={
                <Link to={item.to} aria-current={active ? "page" : undefined} onClick={() => setOpenMobile(false)} />
              }
            >
              <Icon className="size-4" />
              <span>{item.label}</span>
            </SidebarMenuButton>
            {item.section === "mensajes" && unread > 0 ? (
              <SidebarMenuBadge className="rounded-full bg-primary-fill px-1.5 text-primary-fill-foreground! peer-hover/menu-button:text-primary-fill-foreground peer-data-active/menu-button:text-primary-fill-foreground">
                {unread > 99 ? "99+" : unread}
                <span className="sr-only"> sin leer</span>
              </SidebarMenuBadge>
            ) : null}
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}

export function AppSidebar() {
  const { me, role } = useOrg()
  const { setOpenMobile } = useSidebar()
  const { main, bottom } = navItemsFor(role)
  const threads = useThreads()
  const unread = (threads.data ?? []).reduce((sum, t) => sum + (t.unread > 0 ? 1 : 0), 0)
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  async function signOut() {
    await authClient.signOut().catch(() => undefined)
    queryClient.clear()
    navigate({ to: "/entrar" })
  }

  return (
    <Sidebar>
      <SidebarHeader className="gap-3 px-2 pt-3">
        <div className="flex h-9 items-center gap-2 px-2.5 font-extrabold text-[15px] tracking-tight">
          <DumbbellIcon className="size-[18px]" aria-hidden />
          easyGym
        </div>
        <OrgSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <nav aria-label="Menú principal">
              <NavList items={main} unread={unread} />
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-1 px-2 pb-3">
        {bottom.length > 0 ? <NavList items={bottom} unread={0} /> : null}
        <SidebarSeparator className="mx-1 my-1.5" />
        <UserMenu
          name={me.user.name}
          email={me.user.email}
          roleLabel={ROLE_LABEL[role]}
          onSignOut={signOut}
          onNavigate={() => setOpenMobile(false)}
        />
      </SidebarFooter>
    </Sidebar>
  )
}

const THEME_ICON: Record<ThemeChoice, React.ComponentType<{ className?: string }>> = {
  system: MonitorIcon,
  light: SunIcon,
  dark: MoonIcon,
}

function UserMenu({
  name,
  email,
  roleLabel,
  onSignOut,
  onNavigate,
}: {
  name: string
  email: string
  roleLabel: string
  onSignOut: () => void
  onNavigate: () => void
}) {
  const [theme, setTheme] = useTheme()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Tu cuenta: ${name}`}
        className="flex h-12 w-full items-center gap-2.5 rounded-xl px-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:bg-sidebar-accent"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary font-bold text-muted-foreground text-xs">
          {initials(name)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate font-bold text-[13px]">{name}</span>
          <span className="truncate text-muted-foreground text-xs">{roleLabel}</span>
        </span>
        <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5">
            <span className="truncate font-bold text-foreground">{name}</span>
            <span className="truncate font-normal">{email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link to="/cuenta" />} onClick={onNavigate}>
          <UserRoundIcon className="size-4" aria-hidden />
          Mi cuenta
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Tema del panel</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemeChoice)}>
            {(Object.keys(THEME_LABEL) as ThemeChoice[]).map((t) => {
              const Icon = THEME_ICON[t]
              return (
                <DropdownMenuRadioItem key={t} value={t}>
                  <Icon className="size-4" aria-hidden />
                  {THEME_LABEL[t]}
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSignOut}>
          <LogOutIcon className="size-4" aria-hidden />
          Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
