import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"
import { AppSidebar } from "@/components/app-sidebar"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { useNotificationsLive } from "@/lib/notifications"
import { meQueryOptions, OrgProvider, staffMemberships, useMe } from "@/lib/session"

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions)
    if (!me) throw redirect({ to: "/entrar", search: { redirect: location.href } })
    if (staffMemberships(me).length === 0)
      // El equipo de Rutina Club sin gym ni espacio propio entra directo a revisar reseñas.
      throw redirect({ to: me.user.platformRole === "staff" ? "/revision-resenas" : "/crear-organizacion" })
  },
  component: AppLayout,
})

function AppLayout() {
  const me = useMe()
  if (!me.data) return null
  return (
    <OrgProvider me={me.data}>
      <SidebarProvider>
        <AppSidebar />
        <LiveUpdates />
        <SidebarInset className="min-w-0 bg-canvas">
          <Outlet />
        </SidebarInset>
      </SidebarProvider>
    </OrgProvider>
  )
}

/** Tiempo real del panel (avisos): una conexión mientras estás dentro. */
function LiveUpdates() {
  useNotificationsLive()
  return null
}
