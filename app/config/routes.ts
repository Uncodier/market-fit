export interface RouteConfig {
  path: string;
  hasLayout: boolean;
}

export const routes: RouteConfig[] = [
  // Routes with layout (sidebar and topbar)
  { path: "/dashboard", hasLayout: true },
  { path: "/costs", hasLayout: true },
  { path: "/onboarding", hasLayout: true },
  { path: "/control-center", hasLayout: true },
  { path: "/segments", hasLayout: true },
  { path: "/content", hasLayout: true },
  { path: "/people", hasLayout: true },
  { path: "/experiments", hasLayout: true },
  { path: "/requirements", hasLayout: true },
  { path: "/campaigns", hasLayout: true },
  { path: "/assets", hasLayout: true },
  { path: "/canvas", hasLayout: true },
  { path: "/deals", hasLayout: true },
  { path: "/quotations", hasLayout: true },
  { path: "/contracts", hasLayout: true },
  { path: "/leads", hasLayout: true },
  { path: "/sales", hasLayout: true },
  { path: "/sales-home", hasLayout: true },
  { path: "/robots", hasLayout: true },
  { path: "/agents", hasLayout: true },
  { path: "/applications", hasLayout: true },
  { path: "/integrations", hasLayout: true },
  { path: "/chat", hasLayout: true },
  { path: "/notifications", hasLayout: true },
  { path: "/billing/success", hasLayout: false },
  { path: "/billing", hasLayout: true },
  { path: "/payments", hasLayout: true },
  { path: "/settings", hasLayout: true },
  { path: "/skills", hasLayout: true },
  { path: "/connectors", hasLayout: true },
  { path: "/security", hasLayout: true },
  { path: "/help", hasLayout: true },
  { path: "/profile", hasLayout: true },
  { path: "/context", hasLayout: true },
  { path: "/records", hasLayout: true },
  
  // Commerce routes
  { path: "/pos/check-in", hasLayout: true },
  { path: "/pos", hasLayout: true },
  { path: "/catalog", hasLayout: true },
  { path: "/price-lists", hasLayout: true },
  { path: "/inventory", hasLayout: true },
  { path: "/orders", hasLayout: true },
  { path: "/order-lines", hasLayout: true },
  { path: "/shipments", hasLayout: true },
  { path: "/promotions", hasLayout: true },
  { path: "/subscriptions", hasLayout: true },
  { path: "/reservations", hasLayout: true },
  { path: "/visits", hasLayout: true },
  { path: "/purchases", hasLayout: true },
  { path: "/suppliers", hasLayout: true },
  { path: "/bills", hasLayout: true },
  { path: "/accounts-payable", hasLayout: true },
  { path: "/attendance", hasLayout: true },
  { path: "/organization-chart", hasLayout: true },
  { path: "/employee", hasLayout: true },
  { path: "/hr", hasLayout: true },
  { path: "/hr/contracts", hasLayout: true },
  { path: "/hr/recruitment", hasLayout: true },
  { path: "/hr/jobs", hasLayout: true },
  { path: "/hr/applications", hasLayout: true },
  { path: "/hr/candidates", hasLayout: true },
  { path: "/hr/interviews", hasLayout: true },
  { path: "/hr/offers", hasLayout: true },
  { path: "/payroll", hasLayout: true },
  { path: "/clock", hasLayout: false },
  { path: "/transactions", hasLayout: true },
  { path: "/finance", hasLayout: true },
  { path: "/accounts-receivable", hasLayout: true },
  { path: "/accounting", hasLayout: true },
  { path: "/copywriting", hasLayout: true },

  { path: "/create-site", hasLayout: false },
  { path: "/buyer", hasLayout: false },
  { path: "/home", hasLayout: false },
  { path: "/tenders", hasLayout: false },
  { path: "/jobs", hasLayout: false },
  { path: "/sign", hasLayout: false },
  
  // Routes without layout (default)
  { path: "/navigation", hasLayout: false },
  { path: "/cart", hasLayout: false },
  { path: "/login", hasLayout: false },
  { path: "/register", hasLayout: false },
  { path: "/forgot-password", hasLayout: false },
  { path: "/reset-password", hasLayout: false },
  { path: "/verify-email", hasLayout: false },
  { path: "/error", hasLayout: false },
  { path: "/404", hasLayout: false },
  { path: "/500", hasLayout: false },
]

function pathStartsWithRoute(pathname: string, routePath: string): boolean {
  return pathname === routePath || pathname.startsWith(`${routePath}/`)
}

function normalizePathname(rawPathname: string): string {
  return rawPathname.split(/[?#]/)[0] || "/"
}

/**
 * These no-workspace-layout routes already render their own main landmark.
 * Keep this path-based so the root wrapper can decide before rendering children.
 */
export function routeProvidesOwnMainLandmark(rawPathname: string): boolean {
  const pathname = normalizePathname(rawPathname)
  if (pathname === '/billing/success') return true
  const segments = pathname.split("/").filter(Boolean)

  if (segments[0] === "buyer" || segments[0] === "home") {
    return true
  }

  if (segments[0] === "book") {
    return segments.length === 4
  }

  if (segments[0] === "cart") {
    return segments.length === 2 && segments[1] === "checkout"
  }

  if (segments[0] === "marketplace") {
    return (
      segments.length === 1 ||
      segments.length === 2 ||
      (segments.length === 3 && (segments[1] === "promo" || segments[2] === "book"))
    )
  }

  if (segments[0] === "shop" && segments[1]) {
    return (
      segments.length === 2 ||
      segments.length === 3 ||
      (segments.length === 4 && (segments[2] === "promo" || segments[3] === "book"))
    )
  }

  return false
}

export function shouldWrapNoLayoutContentInMain(rawPathname: string): boolean {
  return !shouldUseLayout(rawPathname) && !routeProvidesOwnMainLandmark(rawPathname)
}

/** Full-screen workspace tools still need the current site's screen-access guard. */
export function isStandaloneWorkspaceScreen(rawPathname: string): boolean {
  return pathStartsWithRoute(normalizePathname(rawPathname), "/teleprompter")
}

/** Workspace data providers (site, permissions, robots). Shop/cart keep a lean tree. */
export function shouldUseWorkspaceProviders(rawPathname: string): boolean {
  const pathname = normalizePathname(rawPathname)
  if (shouldUseLayout(pathname)) return true
  return (
    isStandaloneWorkspaceScreen(pathname) ||
    pathname.startsWith("/navigation") ||
    pathname.startsWith("/buyer") ||
    pathStartsWithRoute(pathname, "/home") ||
    pathname.startsWith("/create-site") ||
    pathname.startsWith("/projects") ||
    pathname.startsWith("/demo") ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/billing/success") ||
    pathname.startsWith("/partner-license")
  )
}

export function shouldUseLayout(rawPathname: string): boolean {
  // Strip query parameters for matching
  const pathname = normalizePathname(rawPathname)
  
  // Check if the pathname matches any of our defined routes
  const route = routes.find(route => pathStartsWithRoute(pathname, route.path))
  
  // If we find a matching route, use its layout configuration
  if (route) {
    return route.hasLayout
  }
  
  // For dynamic routes (like /segments/[id], /agents/[id], etc.)
  // we check if the base path should have a layout
  const basePath = pathname.split('/')[1]
  const baseRoute = routes.find(route => route.path === `/${basePath}`)
  
  if (baseRoute) {
    return baseRoute.hasLayout
  }
  
  // Default to no layout for unknown routes
  return false
} 