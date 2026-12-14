"use client"

import { useLocalization } from "@/app/context/LocalizationContext"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useSite } from "../context/SiteContext"
import { useDirectoryLogos } from "../context/use-project-list-logos"
import { isDemoSiteId } from "@/lib/demo-utils"
import { Card, CardContent } from "../components/ui/card"
import { Button } from "../components/ui/button"
import { Skeleton } from "../components/ui/skeleton"
import { Badge } from "../components/ui/badge"
import { EmptyState } from "@/app/components/ui/empty-state"
import { Folder } from "@/app/components/ui/icons"
import { MakinariIsotype } from "@/app/components/ui/makinari-isotype"
import { rememberBillingInterval } from "@/lib/billing-interval-preference"

function getCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`))
  return match ? decodeURIComponent(match[1]) : null
}

function clearCookieEverywhere(name: string) {
  if (typeof document === "undefined") return

  const expires = "Thu, 01 Jan 1970 00:00:00 GMT"
  const base = `${name}=; path=/; expires=${expires}; max-age=0`

  // Default (no domain)
  document.cookie = base

  // Try host and parent domain variants (best effort).
  try {
    const host = window.location.hostname
    if (host && host.includes(".")) {
      document.cookie = `${base}; domain=${host}`
      const parts = host.split(".")
      if (parts.length >= 2) {
        const parent = `.${parts.slice(-2).join(".")}`
        document.cookie = `${base}; domain=${parent}`
      }
    }
  } catch {
    // ignore
  }
}

function exitDemoMode() {
  clearCookieEverywhere("market_fit_demo_site_id")
  localStorage.removeItem("currentSiteId")
  localStorage.removeItem("market_fit_manual_demo")
  const origin = window.location.hostname.startsWith("www.")
    ? window.location.origin.replace("www.", "app.")
    : window.location.origin
  // Reload to discard the demo-bound client and in-memory site state.
  window.location.assign(new URL("/projects", origin).href)
}

export default function ProjectsPage() {
  const { t } = useLocalization()
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('breadcrumb:update', { detail: { title: t('layout.nav.projects.title') } }))
  }, [t])
  const { sites, currentSite, isLoading, setCurrentSite, error, workspaceAccessLost, refreshSites } = useSite()
  const router = useRouter()
  const searchParams = useSearchParams()
  const isManageMode = searchParams?.get('manage') === '1' || searchParams?.get('from') === 'buyer'
  const requestedBillingInterval = searchParams?.get('billingInterval')

  useEffect(() => {
    rememberBillingInterval(requestedBillingInterval)
  }, [requestedBillingInterval])

  const [demoSiteIdFromCookie] = useState<string | null>(() => getCookieValue("market_fit_demo_site_id"))
  const [manualDemoEnabled] = useState(() =>
    typeof window !== "undefined" && localStorage.getItem("market_fit_manual_demo") === "true")

  const isDemoMode =
    !!demoSiteIdFromCookie || manualDemoEnabled || (currentSite?.id?.startsWith("demo-") ?? false)

  const visibleSites = isDemoMode && !isManageMode ? sites : sites.filter(site => !isDemoSiteId(site.id))
  const logos = useDirectoryLogos(visibleSites, !isDemoMode && (isManageMode || !currentSite))

  // If a current site is selected, go to AI Agents (robots)
  useEffect(() => {
    if (!isLoading && currentSite?.id && !isManageMode) {
      router.push("/robots")
    }
  }, [isLoading, currentSite?.id, router, isManageMode])

  // If demo mode is active but no current site is selected, auto-select the demo site.
  useEffect(() => {
    if (isLoading) return
    if (currentSite?.id) return
    if (!isDemoMode) return
    if (isManageMode) return

    const targetDemo =
      (demoSiteIdFromCookie ? sites.find((s) => s.id === demoSiteIdFromCookie) : null) ??
      sites.find((s) => s.id.startsWith("demo-")) ??
      null

    if (!targetDemo) return

    Promise.resolve(setCurrentSite(targetDemo)).finally(() => {
      router.push("/robots")
    })
  }, [isLoading, currentSite?.id, isDemoMode, demoSiteIdFromCookie, sites, setCurrentSite, router, isManageMode])

  const handleSelectSite = async (siteId: string) => {
    const site = sites.find(s => s.id === siteId)
    if (!site) return
    await setCurrentSite(site)
    router.push("/robots")
  }

  const Content = (() => {
    // List visibility does not depend on the workspace/settings loading gate.
    if (isLoading && visibleSites.length === 0) {
      return (
        <div aria-busy="true" className="w-full max-w-2xl mx-auto space-y-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Card key={idx} className="border border-border overflow-hidden">
              <CardContent className="p-4">
                <div className="flex items-center gap-4">
                  <Skeleton className="h-10 w-10 rounded-md" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                  <Skeleton className="h-9 w-24 rounded-md" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )
    }

    return (
      <div className="w-full max-w-2xl mx-auto space-y-3">
        {error && (
          <Card className="border-destructive/40 bg-destructive/5">
            <CardContent role="status" className="p-4 text-sm text-destructive">
              {t("account.projects.loadError", { error: error.message })}
            </CardContent>
          </Card>
        )}
        {visibleSites.map(site => {
          const logo = site.logo_url === undefined ? logos?.[site.id] : site.logo_url
          return <Card key={site.id} className={`border border-border transition-colors ${isLoading ? "" : "hover:border-foreground/20 cursor-pointer"}`} onClick={isLoading ? undefined : () => handleSelectSite(site.id)}>
            <CardContent className="p-4">
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-md bg-muted overflow-hidden flex items-center justify-center">
                  {logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logo} alt={site.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-sm font-medium">{site.name?.charAt(0)?.toUpperCase() || "P"}</span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold truncate">{site.name}</h3>
                    {currentSite?.id === site.id && (
                      <Badge variant="secondary" className="h-5 px-2 text-xs bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border-0">{t("billing.plan.currentBadge")}</Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground truncate">{site.description || site.url || t("account.projects.noDescription")}</p>
                </div>
                <Button
                  variant="secondary"
                  disabled={isLoading}
                  aria-label={t("account.projects.selectAria", { name: site.name })}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleSelectSite(site.id)
                  }}
                >
                  {t("select")}
                </Button>
              </div>
            </CardContent>
          </Card>
        })}

        <Card className="border border-border hover:border-foreground/20 transition-colors cursor-pointer" onClick={() => router.push("/create-site") }>
          <CardContent className="p-4">
            <div className="flex items-center gap-4">
              <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center">
                <span className="text-lg">+</span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold truncate">{t("account.projects.createProject")}</h3>
                <p className="text-sm text-muted-foreground truncate">{t("account.projects.createHelp")}</p>
              </div>
              <Button variant="secondary" onClick={(e) => { e.stopPropagation(); router.push("/create-site") }}>{t("common.create")}</Button>
            </div>
          </CardContent>
        </Card>

        {!error && !workspaceAccessLost && !isLoading && visibleSites.length === 0 && (
          <EmptyState variant="fancy" icon={<Folder />} className="min-h-72"
            title={t('workspaceEmpty.projects.title')} description={t('workspaceEmpty.projects.description')} />
        )}

        {visibleSites.length > 0 && isDemoMode && (
          <Card className="border border-amber-200 bg-amber-50 hover:border-amber-300 transition-colors cursor-pointer" onClick={exitDemoMode}>
            <CardContent className="p-4">
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-md bg-amber-100 flex items-center justify-center text-amber-700">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-amber-900 truncate">{t("account.projects.exitMode")}</h3>
                  <p className="text-sm text-amber-700/80 truncate">{t("account.projects.exitHelp")}</p>
                </div>
                <Button variant="outline" className="border-amber-300 text-amber-700 hover:bg-amber-100" onClick={(e) => {
                  e.stopPropagation()
                  exitDemoMode()
                }}>{t("account.projects.exit")}</Button>
              </div>
            </CardContent>
          </Card>
        )}

        {visibleSites.length > 0 && !isDemoMode && !isManageMode && (
          <Card className="border border-border hover:border-foreground/20 transition-colors cursor-pointer" onClick={() => router.push("/demo") }>
            <CardContent className="p-4">
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center text-muted-foreground">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold truncate">{t("account.projects.viewAccounts")}</h3>
                  <p className="text-sm text-muted-foreground truncate">{t("account.projects.demoHelp")}</p>
                </div>
                <Button variant="outline" onClick={(e) => { e.stopPropagation(); router.push("/demo") }}>{t("account.projects.viewDemos")}</Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    )
  })()

  return (
    <div className="workspace-collection flex w-full items-center justify-center">
      <div className="w-full p-6">
        <div className="flex items-center justify-center mb-8">
          <div className="flex size-[72px] shrink-0 items-center justify-center rounded-full bg-primary/10">
            <MakinariIsotype height={48} loading="eager" />
          </div>
        </div>
        {workspaceAccessLost && (
          <Card className="mx-auto mb-4 w-full max-w-2xl border-destructive/40 bg-destructive/5">
            <CardContent className="space-y-3 p-4 text-sm">
              <div role="alert">
                <p className="font-semibold">{t("workspaceAccess.lostTitle")}</p>
                <p className="text-muted-foreground">{t("workspaceAccess.lostDescription")}</p>
              </div>
              <Button variant="outline" size="sm" disabled={isLoading} onClick={() => void refreshSites()}>
                {t("common.retry")}
              </Button>
            </CardContent>
          </Card>
        )}
        {Content}
      </div>
    </div>
  )
}


