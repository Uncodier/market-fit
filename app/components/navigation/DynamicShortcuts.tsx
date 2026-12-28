"use client"
import { useEffect, useState, useMemo, useRef, type ReactNode } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import {
  isNavItemActive,
  buildNavItemHref,
  type AreaNavItem,
  getNavItemTitle,
  isConfigurationNavPath,
  type WorkspaceArea,
} from "@/app/config/navigation-areas"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useSite } from "@/app/context/SiteContext"
import { useAuth } from "@/app/hooks/use-auth"
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  TouchSensor,
} from "@dnd-kit/core"
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { Star, type LucideIcon } from "@/app/components/ui/icons"
import {
  isPinnedShortcutKey,
  type ShortcutRecord,
} from "./shortcut-types"
import { canonicalizeShortcutRecords } from "./shortcut-normalization"
import { useShortcutSlotCount } from "./use-shortcut-slot-count"
import { NAV_ITEM_ICON, getModuleVisual, ModuleVariant } from "@/app/config/module-visuals"
import { setVisibleSidebarShortcutKeys } from "./use-sidebar-nav-keys"
import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext"
import { getNavKeyForPath } from "@/lib/auth/screen-access"
import { SortableShortcutItem } from "./SortableShortcutItem"
import { ShortcutDropSections, PINNED_SHORTCUT_ZONE, RECENT_SHORTCUT_ZONE } from "./ShortcutDropSections"
import {
  ALL_SHORTCUT_ITEMS,
  type AreaNavItemWithArea,
  prepareSidebarShortcuts,
  removeSidebarShortcut,
  setShortcutPinned,
  withoutConfigurationShortcuts,
} from "./dynamic-shortcut-utils"
import {
  loadShortcuts,
  loadShortcutsFromLocalStorage,
  saveShortcuts,
  SHORTCUTS_UPDATED_EVENT,
  type ShortcutsUpdatedDetail,
} from "./shortcut-storage"

interface DynamicShortcutsProps { isCollapsed: boolean; isMobile?: boolean; fixedShortcuts?: ReactNode }
const ALL_ITEMS = ALL_SHORTCUT_ITEMS

export function DynamicShortcuts({ isCollapsed, isMobile = false, fixedShortcuts }: DynamicShortcutsProps) {
  const { t } = useLocalization()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const navSearchParams = useMemo(() => new URLSearchParams(searchParams.toString()), [searchParams])

  const containerRef = useRef<HTMLDivElement>(null)

  const { user, isLoading: isAuthLoading } = useAuth()
  const { currentSite, isLoading: isSiteLoading } = useSite()
  const siteId = currentSite?.id ?? null
  const shortcutScope = siteId
    ? `${user?.id ?? "anonymous"}:${siteId}`
    : null
  const screenAccess = useOptionalScreenAccess()
  const [shortcuts, setShortcuts] = useState<ShortcutRecord[]>([])
  const slots = useShortcutSlotCount(containerRef, 26, isCollapsed, isMobile)
  const [loadedScope, setLoadedScope] = useState<string | null>(null)
  const isLoaded = shortcutScope !== null && loadedScope === shortcutScope
  // Tracks observed/submitted content, not confirmed DB durability: storage logs
  // DB failures internally. Keep this scoped and dedupe even pending writes.
  const persistenceRef = useRef<{ scope: string; content: string } | null>(null)
  const lastVisit = useRef<{ scope: string; key?: string } | null>(null)

  // Load from DB or local storage
  useEffect(() => {
    if (isAuthLoading || isSiteLoading || !siteId || !shortcutScope) return

    let isMounted = true

    const loadSiteShortcuts = async () => {
      try {
        const loadedShortcuts = await loadShortcuts(user?.id, siteId)

        if (isMounted) {
          const prepared = prepareSidebarShortcuts(loadedShortcuts)
          persistenceRef.current = { scope: shortcutScope, content: JSON.stringify(prepared) }
          setShortcuts(prepared)
          setLoadedScope(shortcutScope)
        }
      } catch (error) {
        console.error("Failed to load shortcuts", error)
        if (isMounted) {
          const prepared = prepareSidebarShortcuts([])
          persistenceRef.current = { scope: shortcutScope, content: JSON.stringify(prepared) }
          setShortcuts(prepared)
          setLoadedScope(shortcutScope)
        }
      }
    }
    void loadSiteShortcuts()

    const handleLocalSync = (event: Event) => {
      const eventSiteId = (
        event as CustomEvent<ShortcutsUpdatedDetail>
      ).detail?.siteId
      if (eventSiteId && eventSiteId !== siteId) return

      setShortcuts(
        prepareSidebarShortcuts(loadShortcutsFromLocalStorage(siteId)),
      )
    }

    window.addEventListener(SHORTCUTS_UPDATED_EVENT, handleLocalSync)
    return () => {
      isMounted = false
      window.removeEventListener(SHORTCUTS_UPDATED_EVENT, handleLocalSync)
    }
  }, [
    user?.id,
    isAuthLoading,
    isSiteLoading,
    siteId,
    shortcutScope,
  ])

  // Save to DB and local storage
  useEffect(() => {
    if (!isLoaded || !siteId || isAuthLoading || isSiteLoading || !shortcutScope) return

    const content = JSON.stringify(shortcuts)
    if (persistenceRef.current?.scope === shortcutScope && persistenceRef.current.content === content) return
    const submission = { scope: shortcutScope, content }
    persistenceRef.current = submission
    void saveShortcuts(user?.id, siteId, shortcuts).catch((error) => {
      if (persistenceRef.current === submission) persistenceRef.current = null
      console.error("Failed to save shortcuts", error)
    })
  }, [shortcuts, isLoaded, siteId, user?.id, shortcutScope, isAuthLoading, isSiteLoading])

  // Check if current route matches any item and add it if not exists
  useEffect(() => {
    if (!isLoaded || !shortcutScope || (screenAccess && !screenAccess.isReady)) return

    const activeItem = ALL_ITEMS.find(item => isNavItemActive(item, pathname, navSearchParams))
    const enteredFromAnotherApp = lastVisit.current?.scope === shortcutScope && lastVisit.current.key !== activeItem?.key
    lastVisit.current = { scope: shortcutScope, key: activeItem?.key }
    if (isConfigurationNavPath(pathname, navSearchParams)) return
    if (activeItem) {
      if (screenAccess && !screenAccess.canAccessNavKey(activeItem.key)) return
      setShortcuts(prev => {
        const canonicalShortcuts = canonicalizeShortcutRecords(prev)
        const exists = canonicalShortcuts.some(
          (shortcut) => shortcut.id === activeItem.key,
        )
        if (!exists) {
          return [
            { id: activeItem.key, pinned: false },
            ...canonicalShortcuts,
          ]
        } else {
          const index = canonicalShortcuts.findIndex(
            (shortcut) => shortcut.id === activeItem.key,
          )
          const entry = canonicalShortcuts[index]
          if (entry.defaultPin) {
            // Reloading or resizing the current page is not a new visit.
            if (entry.defaultPin === "dismissed" && !enteredFromAnotherApp) return prev
            const visited = setShortcutPinned(entry, entry.pinned)
            if (!entry.pinned) return [visited, ...canonicalShortcuts.filter((item) => item !== entry)]
            return canonicalShortcuts.map((item) => item === entry ? visited : item)
          }
          if (shouldPromoteShortcut(canonicalShortcuts, index, slots, isMobile)) {
            const next = [...canonicalShortcuts];
            const item = next.splice(index, 1)[0];
            return [item, ...next];
          }
        }
        return canonicalShortcuts
      })
    } else {
      // Exclude paths that are handled explicitly in Sidebar or are root
      if (
        pathname && 
        pathname !== "/" && 
        pathname !== "/robots" && 
        !pathname.startsWith("/robots/") &&
        pathname !== "/navigation" &&
        !(pathname.startsWith("/dashboard") && navSearchParams.get("tab") === "overview") &&
        pathname !== "/notifications" &&
        !pathname.startsWith("/notifications/") &&
        !pathname.startsWith("/profile") &&
        !isConfigurationNavPath(pathname, navSearchParams)
      ) {
        const fullHref = pathname + (searchParams.toString() ? `?${searchParams.toString()}` : "");
        const customId = `custom-${pathname.replace(/\//g, '-')}`;
        
        setShortcuts(prev => {
          const exists = prev.some(
            (shortcut) =>
              shortcut.id === customId ||
              shortcut.href === pathname ||
              shortcut.href === fullHref
          )
          
          if (!exists) {
            const segments = pathname.split('/').filter(Boolean);
            let title = segments[segments.length - 1] || pathname;
            if (title.length > 0) {
              try {
                title = decodeURIComponent(title);
              } catch (e) {}
              title = title.charAt(0).toUpperCase() + title.slice(1).replace(/-/g, ' ');
            }
            
            return [{
              id: customId,
              title,
              href: fullHref,
              isCustom: true,
              pinned: false,
            }, ...prev];
          } else {
            const index = prev.findIndex(
              (shortcut) =>
                shortcut.id === customId ||
                shortcut.href === pathname ||
                shortcut.href === fullHref
            )
            if (shouldPromoteShortcut(prev, index, slots, isMobile)) {
              const next = [...prev];
              const item = next.splice(index, 1)[0];
              return [item, ...next];
            }
          }
          return prev;
        });
      }
    }
  }, [pathname, navSearchParams, searchParams, isLoaded, shortcutScope, slots, screenAccess, isMobile])

  const handleRemove = (idToRemove: string) => {
    setShortcuts((prev) => removeSidebarShortcut(prev, idToRemove))
  }

  const handlePinnedChange = (id: string, pinned: boolean) => {
    setShortcuts((prev) =>
      prev.map((shortcut) =>
        shortcut.id === id ? setShortcutPinned(shortcut, pinned) : shortcut
      )
    )
  }

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        delay: 500,
        tolerance: 5,
      },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 250,
        tolerance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    
    if (!over) return

    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(50)
    }

    setShortcuts((items) => {
      const activeId = String(active.id)
      const overId = String(over.id)
      const oldIndex = items.findIndex((shortcut) => shortcut.id === activeId)
      if (oldIndex < 0) return items

      const overShortcut = items.find((shortcut) => shortcut.id === overId)
      const targetPinned =
        overId === PINNED_SHORTCUT_ZONE
          ? true
          : overId === RECENT_SHORTCUT_ZONE
            ? false
            : overShortcut?.pinned

      const next = items.map((shortcut) =>
        shortcut.id === activeId && targetPinned !== undefined
          ? setShortcutPinned(shortcut, targetPinned)
          : shortcut
      )
      const newIndex = next.findIndex((shortcut) => shortcut.id === overId)
      return newIndex >= 0 && oldIndex !== newIndex
        ? arrayMove(next, oldIndex, newIndex)
        : next
    })
  }

  const allowedShortcuts = useMemo(() => {
    if (!isLoaded || (screenAccess && !screenAccess.isReady)) return []

    const eligible = withoutConfigurationShortcuts(
      canonicalizeShortcutRecords(shortcuts).filter((entry) => entry.defaultPin !== "dismissed"),
    )
    if (!screenAccess) return eligible
    return eligible.filter((entry) => {
      if (!entry.isCustom) return screenAccess.canAccessNavKey(entry.id)
      if (!entry.href) return false
      try {
        const url = new URL(entry.href, "http://local")
        const key = getNavKeyForPath(url.pathname, url.searchParams)
        return !key || screenAccess.canAccessNavKey(key)
      } catch {
        return true
      }
    })
  }, [isLoaded, screenAccess, shortcuts])

  const pinnedShortcuts = useMemo(
    () => allowedShortcuts.filter((entry) => entry.pinned),
    [allowedShortcuts]
  )
  const pinnedOverview = pinnedShortcuts.find(
    (entry) => entry.id === "reportOverview"
  )
  const userPinnedShortcuts = pinnedShortcuts.filter(
    (entry) => entry.id !== "reportOverview"
  )
  const visibleRecentShortcuts = useMemo(
    () =>
      allowedShortcuts
        .filter((entry) => !entry.pinned)
        .slice(0, Math.max(0, slots - pinnedShortcuts.length)),
    [allowedShortcuts, pinnedShortcuts.length, slots]
  )
  // Only show the empty hint for an unpinned list, not for pins hidden by access rules.
  const showEmptyPinned = allowedShortcuts.length > 0 && !shortcuts.some(entry => entry.pinned)
  const visibleShortcuts = useMemo(
    () => [...pinnedShortcuts, ...visibleRecentShortcuts],
    [pinnedShortcuts, visibleRecentShortcuts]
  )

  useEffect(() => {
    const ids = visibleShortcuts.flatMap((entry) => {
      if (!entry.id || entry.isCustom || isPinnedShortcutKey(entry.id)) return []
      return [entry.id]
    })
    setVisibleSidebarShortcutKeys(ids)
    return () => setVisibleSidebarShortcutKeys([])
  }, [visibleShortcuts])

  let bestMatchId: string | null = null;
  let maxMatchLength = -1;

  visibleShortcuts.forEach((entry) => {
    const isCustom = Boolean(entry.isCustom)
    const id = entry.id

    let isMatch = false
    let matchLen = 0

    if (isCustom && entry.href) {
      isMatch = pathname === entry.href || pathname.startsWith(entry.href + '?') || pathname.startsWith(entry.href + '/')
      matchLen = entry.href.length
    } else {
      const item = ALL_ITEMS.find(i => i.key === id)
      if (item) {
        isMatch = isNavItemActive(item, pathname, navSearchParams)
        matchLen = (item.href || "").length
        if (item.dashboardTab) matchLen += item.dashboardTab.length
        if (item.settingsTab) matchLen += item.settingsTab.length
        if (item.robotsMode) matchLen += item.robotsMode.length
      }
    }

    if (isMatch && matchLen > maxMatchLength) {
      maxMatchLength = matchLen
      bestMatchId = id
    }
  })

  const renderShortcut = (entry: ShortcutRecord) => {
    const isCustom = Boolean(entry.isCustom)
    const id = entry.id

    let item: AreaNavItem | undefined
    let icon: LucideIcon | null = Star
    let linkHref = ""
    let title = ""
    let visual: ModuleVariant | undefined
    let moduleImage:
      | { area: WorkspaceArea; itemKey: string }
      | undefined

    if (isCustom && entry.href) {
      item = { key: id, href: entry.href }
      linkHref = entry.href
      title = entry.title || id
    } else {
      item = ALL_ITEMS.find((candidate) => candidate.key === id)
      if (!item) return null
      icon = NAV_ITEM_ICON[item.key] || Star
      linkHref = buildNavItemHref(item, navSearchParams)
      title = getNavItemTitle(item, t) || item.key
      if ((item as AreaNavItemWithArea).area) {
        const area = (item as AreaNavItemWithArea).area
        visual = getModuleVisual(area, item.key)
        moduleImage = { area, itemKey: item.key }
      }
    }

    return (
      <SortableShortcutItem
        key={id}
        id={id}
        item={item}
        icon={icon}
        linkHref={linkHref}
        isActive={id === bestMatchId}
        isCollapsed={isCollapsed}
        isPinned={entry.pinned}
        canRemove={id !== "reportOverview"}
        title={title}
        visual={visual}
        moduleImage={moduleImage}
        onPinnedChange={handlePinnedChange}
        onRemove={handleRemove}
        t={t}
      />
    )
  }

  return (
    <div ref={containerRef} className="flex min-h-0 w-full flex-col">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext
          items={[...(pinnedOverview ? [pinnedOverview] : []), ...userPinnedShortcuts, ...visibleRecentShortcuts].map((entry) => entry.id)}
          strategy={verticalListSortingStrategy}
        >
          <ShortcutDropSections
            pinnedShortcuts={userPinnedShortcuts}
            pinnedOverview={pinnedOverview}
            recentShortcuts={visibleRecentShortcuts}
            fixedShortcuts={fixedShortcuts}
            isCollapsed={isCollapsed}
            showEmptyPinned={showEmptyPinned}
            renderShortcut={renderShortcut}
          />
        </SortableContext>
      </DndContext>
    </div>
  )
}

function shouldPromoteShortcut(entries: ShortcutRecord[], index: number, slots: number, isMobile: boolean) {
  const preceding = entries.slice(0, index).filter((entry) => entry.defaultPin !== "dismissed")
  if (!isMobile) return preceding.length >= slots
  if (entries[index].pinned) return false
  const pinnedCount = entries.filter((entry) => entry.pinned).length
  const recentIndex = preceding.filter((entry) => !entry.pinned).length
  return recentIndex >= Math.max(1, slots - pinnedCount)
}
