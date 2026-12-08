import type { QueryClient } from "@tanstack/react-query"
import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router"
import { AuthLayout } from "@/components/auth-layout"
import { ConnectionBanner } from "@/components/connection-banner"
import { buttonVariants } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <TooltipProvider>
      <ConnectionBanner />
      <Outlet />
      <Toaster position="bottom-right" />
    </TooltipProvider>
  ),
  notFoundComponent: () => (
    <AuthLayout
      title="No encontramos esta página"
      subtitle="Puede que el enlace esté mal escrito o que la página ya no exista."
    >
      <Link to="/" className={buttonVariants({ className: "w-full" })}>
        Ir al inicio
      </Link>
    </AuthLayout>
  ),
})
