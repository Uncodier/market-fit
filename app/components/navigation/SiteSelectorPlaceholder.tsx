import { useCallback, useRef, useState, useSyncExternalStore } from "react"
import { readSiteSelectionLabel, SITE_SELECTION_CACHE_KEY } from "@/app/context/site-selection-cache"
import { isDemoModeActive } from "@/lib/demo-utils"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import { AlertCircle, Folder, RotateCcw } from "../ui/icons"
import { Skeleton } from '../ui/skeleton'
import { SIDEBAR_ICON_CLASS, SIDEBAR_SELECTOR_CONTENT_CLASS, SIDEBAR_HEADER_SECTION_CLASS, SIDEBAR_MOBILE_HEADER_SECTION_CLASS } from "./sidebar-metrics"

const noServerHint = () => null

// SiteContext clears the cache on denial, sign-out and authoritative removal. Read
// it again on render rather than retaining a label past one of those transitions.
function useSavedProjectName(actorId: string | null, currentSiteId?: string) {
  const read = useCallback(() => actorId && !isDemoModeActive()
    ? readSiteSelectionLabel(actorId, currentSiteId) : null, [actorId, currentSiteId])
  const subscribe = useCallback((notify: () => void) => {
    if (!actorId) return () => {}
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => {
      clearTimeout(timer)
      const hint = read()
      if (hint) timer = setTimeout(update, Math.max(0, hint.expiresAt - Date.now()))
      notify()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SITE_SELECTION_CACHE_KEY || event.key === "currentSiteId") update()
    }
    update()
    window.addEventListener("storage", onStorage)
    return () => { clearTimeout(timer); window.removeEventListener("storage", onStorage) }
  }, [actorId, read])
  return useSyncExternalStore(subscribe, () => read()?.name ?? null, noServerHint)
}

interface PlaceholderProps {
  actorId: string | null
  currentSiteId?: string
  collapsed: boolean
  isMobile: boolean
  loading: boolean
  failed: boolean
  retry: () => Promise<void>
}

/** A label, never a Site: no project switch, logo fetch, settings, or create action. */
export function SiteSelectorPlaceholder({ actorId, currentSiteId, collapsed, isMobile, loading, failed, retry }: PlaceholderProps) {
  const name = useSavedProjectName(loading || failed ? actorId : null, currentSiteId)
  const pending = useRef(false)
  const [retrying, setRetrying] = useState(false)
  const status = failed ? "Couldn't load project" : "No project selected"
  const Icon = failed ? AlertCircle : Folder
  const rowClass = cn(
    "flex min-w-0 items-center",
    isMobile ? "min-h-16" : "min-h-10",
    collapsed ? "w-10 justify-center" : cn("w-full", SIDEBAR_SELECTOR_CONTENT_CLASS)
  )
  const sectionClass = cn(SIDEBAR_HEADER_SECTION_CLASS, collapsed && "justify-center py-2", isMobile && SIDEBAR_MOBILE_HEADER_SECTION_CLASS)

  async function onRetry() {
    if (!actorId || !failed || loading || pending.current) return
    pending.current = true
    setRetrying(true)
    try { await retry() }
    catch { /* SiteContext owns load errors. A failed read remains retryable. */ }
    finally { pending.current = false; setRetrying(false) }
  }

  if (loading || retrying) return <div role="status" aria-label={name ?? 'Loading project'} aria-busy="true"
    className={sectionClass}>
    <div className={cn(rowClass, "motion-reduce:[&_.animate-pulse]:animate-none")}>
      <Skeleton aria-hidden="true" className={cn(SIDEBAR_ICON_CLASS, "shrink-0 rounded-full")} />
      {!collapsed && <Skeleton aria-hidden="true" className="h-4 w-32 min-w-0" />}
    </div>
  </div>

  return (
    <div className={sectionClass}>
      <div className={cn(rowClass, collapsed && "flex-col")}>
        <div role="status" title={collapsed ? [name, status].filter(Boolean).join(" — ") : undefined}
          className="flex min-w-0 flex-1 items-center gap-3 text-xs">
          <span className={cn(SIDEBAR_ICON_CLASS, "grid shrink-0 place-items-center")}>
            <Icon aria-hidden className="h-5 w-5 text-muted-foreground motion-reduce:animate-none" />
          </span>
          <span className={cn("min-w-0", collapsed && "sr-only")}>
            {name && <span className="block truncate font-medium">{name}</span>}
            <span className="block text-xs text-muted-foreground">{status}</span>
          </span>
        </div>
        {actorId && failed && !loading && (
          <Button type="button" variant="outline" size={collapsed ? "icon" : "sm"} aria-label="Retry loading project"
            title="Retry loading project" onClick={onRetry} disabled={retrying}>
            {collapsed ? <RotateCcw aria-hidden className="h-4 w-4" /> : "Retry"}
          </Button>
        )}
      </div>
    </div>
  )
}