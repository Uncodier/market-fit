"use client"

import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { Sidebar } from "./components/navigation/Sidebar"
import { TopBar } from "./components/navigation/TopBar"
import { WorkspaceWithAssistant } from './components/screen-assistant/WorkspaceWithAssistant'
import { MobileWorkspaceNavigation } from "./components/navigation/MobileWorkspaceNavigation"
import { usePathname, useSearchParams } from "next/navigation"
import { useState, useEffect } from "react"
import { cn } from "@/lib/utils"
import { WorkspaceStartupBoundary, WorkspaceStartupContent } from './workspace-preview/WorkspaceStartupBoundary'
import { useLayout } from "./context/LayoutContext"
import { NotificationsProvider } from "./notifications/context/NotificationsContext"
import { usePageRefreshPrevention } from "./hooks/use-prevent-refresh"
import { useWakeSessionRefresh } from "./hooks/use-wake-session-refresh"
import { useNavigationFeedback } from "./hooks/use-navigation-feedback"
import { useArtifactRouterPatch } from "./hooks/use-artifact-router-patch"
import { useMobileViewport } from "./hooks/use-mobile-view"
import { useLocalization } from "./context/LocalizationContext"
import { ScreenAccessRedirect } from "./components/navigation/ScreenAccessRedirect"
import { GuidedTour } from "./components/onboarding/GuidedTour"

const pathToNavKey: Record<string, string> = {
  "/dashboard": "dashboard",
  "/control-center": "controlCenter",
    "/pos/check-in": "checkIn",
    "/pos": "pos",
    "/catalog": "catalog",
    "/price-lists": "priceLists",
    "/inventory": "inventory",
    "/orders": "orders",
    "/shipments": "shipments",
  "/reservations": "reservations",
  "/accounting/entries": "journalEntries",
  "/accounting": "chartOfAccounts",
  "/finance": "financeReports",
  "/chat": "chat",

  "/promotions": "promotions",
  "/segments": "segments",
  "/people": "people",
  "/content": "content",
  "/experiments": "experiments",
  "/requirements": "requirements",
  "/assets": "assets",
  "/canvas": "canvases",
  "/notifications": "notifications",
  "/leads": "leads",
  "/sales": "sales",
  "/billing": "billing",
  "/robots": "robots",
  "/agents": "agents",
  "/profile": "profile",
  "/settings": "settings",
  "/skills": "skills",
  "/connectors": "connectors",
  "/create-site": "createSite",
  "/projects": "projects",
  "/context": "context",
  "/costs": "costs",
  "/onboarding": "onboarding",
}

function getNavigationTitle(pathname: string, t: (key: string) => string): { title: string, helpText?: string } {
  // Find matching key (support exact paths and subpaths like /catalog/[id])
  let key = pathToNavKey[pathname];
  if (!key) {
    const matchingPrefix = Object.keys(pathToNavKey).find(path => pathname.startsWith(path + '/'));
    if (matchingPrefix) key = pathToNavKey[matchingPrefix];
  }
  
  if (!key) return { title: t('layout.topbar.dashboard') || 'Dashboard' }
  const title = t(`layout.nav.${key}.title`) || key.charAt(0).toUpperCase() + key.slice(1)
  const helpText = t(`layout.nav.${key}.help`)
  return { title, helpText: helpText || undefined }
}

/**
 * Limpia un UUID de comillas extras o caracteres no válidos
 * @param id Posible UUID con formato incorrecto
 * @returns UUID limpio o null si no es válido
 */
function cleanUUID(id: string | null): string | null {
  if (!id) return null
  
  // Eliminar comillas extras si existen
  let cleaned = id.replace(/["']/g, '')
  
  // Verificar el formato básico de UUID después de limpiar
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleaned)) {
    return cleaned
  }
  
  // Caso especial para "default" u otros valores especiales
  if (cleaned === "default") return cleaned
  
  console.warn("UUID inválido después de limpieza:", id, "->", cleaned)
  return null
}

/**
 * Función segura para limpiar valores en localStorage
 * Se ejecuta al inicio para corregir posibles formatos incorrectos
 */
function cleanLocalStorageOnStartup() {
  if (typeof window === 'undefined') return
  
  try {
    
    // Verificar currentSiteId
    const rawSiteId = localStorage.getItem("currentSiteId")
    
    if (rawSiteId) {
      // Intentar diferentes métodos de limpieza
      let cleanedId
      
      // 1. Intentar parsear como JSON
      try {
        const parsed = JSON.parse(rawSiteId)
        if (typeof parsed === 'string') {
          cleanedId = parsed.replace(/["']/g, '')
        }
      } catch {
        // 2. Intentar limpiar directamente
        cleanedId = rawSiteId.replace(/["']/g, '')
      }
      
      // 3. Verificar formato básico de UUID
      if (isKnownDemoSite(cleanedId) || (cleanedId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanedId))) {
        // Si el valor limpio es diferente del original y es un UUID válido, actualizarlo
        if (cleanedId !== rawSiteId) {
          localStorage.setItem("currentSiteId", cleanedId)
        }
      } 
      // 4. Caso especial para "default"
      else if (cleanedId === "default") {
        if (cleanedId !== rawSiteId) {
          localStorage.setItem("currentSiteId", "default")
        }
      }
      // 5. Si es un valor completamente inválido, eliminarlo
      else {
        console.warn("UUID inválido encontrado, limpiando localStorage...")
        localStorage.removeItem("currentSiteId")
      }
    }
    
  } catch (error) {
    console.error("Error durante la limpieza de localStorage:", error)
  }
}

// Componente interno que usa el contexto
function LayoutClientInner({
  children,
  pathname,
  breadcrumbFromEvent,
  customTitle,
}: {
  children: React.ReactNode
  pathname: string
  breadcrumbFromEvent: React.ReactNode
  customTitle: string | null
}) {
  const searchParams = useSearchParams()
  const isArtifact = searchParams.get("artifact") === "true"
  
  const { t } = useLocalization()
  const { isLayoutCollapsed, sidebarMode, sidebarWidth, sidebarReady, cycleSidebarMode, robotsViewMode } = useLayout()
  const isMobile = useMobileViewport()
  const sidebarInset = !sidebarReady || isMobile === null ? 'var(--workspace-sidebar-inset, 0px)' : isMobile ? 0 : sidebarWidth
  const [isCreateSaleOpen, setIsCreateSaleOpen] = useState(false)
  const [revealSidebarForTour, setRevealSidebarForTour] = useState(false)
  const [mobileSidebarRoute, setMobileSidebarRoute] = useState<string | null>(null)
  const route = `${pathname}?${searchParams.toString()}`
  const isMobileSidebarOpen = isMobile === true && mobileSidebarRoute === route
  // Discard stale state so returning to the same route or viewport never reopens the menu.
  if (mobileSidebarRoute !== null && !isMobileSidebarOpen) setMobileSidebarRoute(null)

  // Clean up body pointer-events on navigation.
  useEffect(() => {
    // Sometimes Radix UI components (Dialogs, Dropdowns) leave pointer-events: none 
    // on body when navigating before they fully close, causing clicks to be ignored
    document.body.style.pointerEvents = '';
    document.documentElement.style.pointerEvents = '';
    
  }, [pathname])

  useWakeSessionRefresh()
  useNavigationFeedback()
  useArtifactRouterPatch()

  // Pages that need full-height layout (no scroll, fixed height container)
  const isChatPage = pathname && pathname.startsWith('/chat');
  const isRobotsPage = pathname && pathname.startsWith('/robots');
  const isAppPage = isChatPage || isRobotsPage;

  let pageCustomTitle: string | null = null;
  let customHelpText: string | null = null;
  let customBreadcrumb: React.ReactNode = null;
  
  if (pathname && pathname.startsWith('/chat')) {
    pageCustomTitle = t('layout.topbar.chat') || "Chat";
    customHelpText = t('layout.topbar.chatHelp') || "Chatting with your agent";
    
    if (breadcrumbFromEvent) {
      customBreadcrumb = breadcrumbFromEvent;
    } else {
      const childrenAsAny = children as any;
      if (childrenAsAny && childrenAsAny.type && childrenAsAny.type.breadcrumb) {
        customBreadcrumb = childrenAsAny.type.breadcrumb;
      }
    }
  }
  
  const currentPage = pageCustomTitle || customTitle
    ? { title: pageCustomTitle || customTitle, helpText: customHelpText }
    : getNavigationTitle(pathname, t);
  const showBreadcrumbRow = !isAppPage && Boolean(customBreadcrumb)

  // Determinar si estamos en la página de login
  const isLoginPage = pathname === '/auth/login'

  // Handle create sale button click
  const handleCreateSaleClick = () => {
    window.dispatchEvent(new CustomEvent('sales:create'))
  }

  // Handle create deal button click
  const handleCreateDealClick = () => {
    window.dispatchEvent(new CustomEvent('deals:create'))
  }

  if (isArtifact) {
    return (
      <div className="flex min-h-[100dvh] w-full bg-background">
        <div className="flex-1 flex flex-col min-w-0 transition-[padding] duration-300 ease-in-out">
          <main 
            className={cn(
              "flex-1 min-w-0 relative",
              (isChatPage) ? "flex flex-col overflow-hidden" : (isRobotsPage ? "flex flex-col overflow-visible" : "overflow-visible")
            )} 
            style={{
              ...(isAppPage ? { height: '100dvh' } : {}),
              '--topbar-height': '0px'
            } as React.CSSProperties}
          >
            {children}
          </main>
        </div>
      </div>
    )
  }

  return (
    <div data-workspace-layout className={cn(
      "flex min-h-[100dvh] w-full bg-background",
      isLayoutCollapsed ? "collapsed" : ""
    )}>
        {isLoginPage || pathname.startsWith("/navigation") ? (
          // Para la página de login o rutas sin layout, mostrar el contenido con el Tour si aplica
          <div className="min-h-[100dvh] w-full relative">
            {!isLoginPage && <GuidedTour />}
            {children}
          </div>
        ) : (
          // Para el resto de páginas, mostrar el layout completo
          <div data-workspace-chrome={showBreadcrumbRow ? "breadcrumbs" : "standard"} className="flex overflow-visible relative min-h-[100dvh] w-full">
            {sidebarReady ? <Sidebar
              desktopVisible={isMobile === false}
              isMobile={isMobile === true}
              isCollapsed={isLayoutCollapsed}
              sidebarMode={sidebarMode}
              route={route}
              revealForTour={revealSidebarForTour}
              onCollapse={cycleSidebarMode}
              isMobileOpen={isMobileSidebarOpen}
              onMobileClose={() => setMobileSidebarRoute(null)}
              className="flex-none"
            /> : <div aria-hidden="true" className="workspace-frame-rail" />}
            {/* TOUR EXPLICITAMENTE RENDERIZADO */}
            <GuidedTour onSidebarRevealChange={setRevealSidebarForTour} />
            <ScreenAccessRedirect />
            <WorkspaceStartupBoundary pathname={pathname} search={searchParams.toString()}>
            <WorkspaceWithAssistant sidebarWidth={isMobile ? 0 : sidebarWidth} topbar={
              <TopBar
                title={currentPage.title || ""}
                helpText={currentPage.helpText || undefined}
                isCollapsed={isLayoutCollapsed}
                sidebarMode={sidebarMode}
                onCollapse={cycleSidebarMode}
                isMobile={isMobile === true}
                isMobileSidebarOpen={isMobileSidebarOpen}
                onMobileSidebarOpen={() => setMobileSidebarRoute(route)}
                className="fixed top-0 right-0 left-0 transition-[padding] duration-300 ease-in-out motion-reduce:transition-none"
                style={{ paddingLeft: sidebarInset }}
                breadcrumb={customBreadcrumb}
                onCreateSale={pathname === "/sales" ? handleCreateSaleClick : undefined}
                onCreateDeal={pathname === "/deals" ? handleCreateDealClick : undefined}
                viewMode={robotsViewMode}
              />
            }>
            <div
              className="flex-1 flex flex-col min-w-0 transition-[padding] duration-300 ease-in-out motion-reduce:transition-none"
              style={{ paddingLeft: sidebarInset }}
            >
              {!isRobotsPage && (
                <div aria-hidden="true" className="h-[var(--topbar-height)] flex-none" />
              )}
              <main 
                className={cn(
                  "flex-1 min-w-0",
                  (isChatPage) ? "flex flex-col overflow-hidden" : (isRobotsPage ? "flex flex-col overflow-hidden" : "overflow-visible")
                )} 
                style={{
                  ...(isAppPage ? { height: isRobotsPage ? '100dvh' : 'calc(100dvh - var(--topbar-height))' } : {})
                } as React.CSSProperties}
              >
                <WorkspaceStartupContent>{children}</WorkspaceStartupContent>
              </main>
            </div>
            </WorkspaceWithAssistant>
            </WorkspaceStartupBoundary>
          </div>
        )}
        {!isLoginPage && isMobile === true && <MobileWorkspaceNavigation />}
      </div>
  )
}

export default function LayoutClient({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [isMounted, setIsMounted] = useState(false)
  const [breadcrumbFromEvent, setBreadcrumbFromEvent] = useState<React.ReactNode>(null)
  const [customTitle, setCustomTitle] = useState<string | null>(null)

  // Use the page refresh prevention hook
  usePageRefreshPrevention()

  // Inicialización crítica (ejecutar inmediatamente)
  useEffect(() => {
    setIsMounted(true)
  }, [])

  // Operaciones no críticas (deferir)
  useEffect(() => {
    if (!isMounted) return

    // Limpiar localStorage después de la carga inicial
    const cleanupTimer = setTimeout(() => {
      cleanLocalStorageOnStartup()
    }, 1000)

    // Manejar eventos de breadcrumb
    const handleBreadcrumbUpdate = (event: any) => {
      if (event.detail) {
        // If title is provided, update the customTitle state
        if (event.detail.title !== undefined) {
          setCustomTitle(event.detail.title);
        }
        
        // Original behavior for backward compatibility
        if (event.detail?.breadcrumb) {
          setBreadcrumbFromEvent(event.detail.breadcrumb)
        }
      }
    }
    
    window.addEventListener('breadcrumb:update', handleBreadcrumbUpdate as EventListener)
    
    return () => {
      clearTimeout(cleanupTimer)
      window.removeEventListener('breadcrumb:update', handleBreadcrumbUpdate as EventListener)
    }
  }, [isMounted])

  // Mostrar la página con posible indicador de error
  // NOTE: ThemeProvider, SiteProvider, and LayoutProvider are NOT wrapped here.
  // They already exist in Providers.tsx (app/providers/Providers.tsx) which wraps
  // the entire app. Duplicating them here created two independent React context
  // instances -- RobotsProvider (in Providers.tsx) read from the OUTER SiteProvider
  // while page components read from the INNER one, causing state desync.
  return (
    <NotificationsProvider active={pathname === '/notifications'}>
      <LayoutClientInner
        pathname={pathname}
        breadcrumbFromEvent={breadcrumbFromEvent}
        customTitle={customTitle}
      >
        {children}
      </LayoutClientInner>
    </NotificationsProvider>
  )
} 