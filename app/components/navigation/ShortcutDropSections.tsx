import type { ReactNode } from "react"
import { useDroppable } from "@dnd-kit/core"
import { Star } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { SIDEBAR_ICON_CLASS, SIDEBAR_SELECTOR_CONTENT_CLASS } from "./sidebar-metrics"
import type { ShortcutRecord } from "./shortcut-types"

export const PINNED_SHORTCUT_ZONE = "sidebar-pinned-zone"
export const RECENT_SHORTCUT_ZONE = "sidebar-recent-zone"

interface ShortcutDropSectionsProps {
  pinnedShortcuts: ShortcutRecord[]
  pinnedOverview?: ShortcutRecord
  recentShortcuts: ShortcutRecord[]
  fixedShortcuts?: ReactNode
  isCollapsed: boolean
  showEmptyPinned: boolean
  renderShortcut: (entry: ShortcutRecord) => ReactNode
}

export function ShortcutDropSections({
  pinnedShortcuts, pinnedOverview, recentShortcuts, fixedShortcuts, isCollapsed, showEmptyPinned: showEmptyHint, renderShortcut,
}: ShortcutDropSectionsProps) {
  const { setNodeRef: pinnedRef, isOver: overPinned, active } = useDroppable({ id: PINNED_SHORTCUT_ZONE })
  const { setNodeRef: recentRef, isOver: overRecent } = useDroppable({ id: RECENT_SHORTCUT_ZONE })
  const hasPins = Boolean(pinnedOverview) || pinnedShortcuts.length > 0
  const showEmptyPinned = !hasPins && (showEmptyHint || Boolean(active))
  const showPinned = hasPins || showEmptyPinned

  return (
    <>
      {fixedShortcuts && (
        <div data-sidebar-fixed-shortcuts className={cn("flex w-full flex-col space-y-1", showPinned && "mb-2 border-b border-black/5 pb-2 dark:border-white/5")}>
          {fixedShortcuts}
        </div>
      )}

      {showPinned && (
        <section
          ref={pinnedRef}
          data-sidebar-pinned-apps
          aria-label="Pinned apps"
          className={cn("flex min-h-10 w-full flex-col space-y-1 rounded-xl transition-colors", overPinned && "bg-accent/60")}
        >
          {pinnedOverview && renderShortcut(pinnedOverview)}
          {pinnedShortcuts.map(renderShortcut)}
          {showEmptyPinned && (
            <div data-sidebar-empty-pinned title="Drag apps here to pin them" className={cn(
              "mx-auto flex h-10 items-center rounded-xl border border-dashed text-xs text-muted-foreground",
              isCollapsed ? "w-10 justify-center" : cn("w-full", SIDEBAR_SELECTOR_CONTENT_CLASS)
            )}>
              <span className={cn(SIDEBAR_ICON_CLASS, "grid shrink-0 place-items-center")}>
                <Star className="h-4 w-4" aria-hidden />
              </span>
              {!isCollapsed && <span className="truncate">Drop apps here</span>}
            </div>
          )}
        </section>
      )}

      {showPinned || recentShortcuts.length > 0 ? (
        <div
          ref={recentRef}
          className={cn("mt-2 flex min-h-2 w-full flex-col space-y-1 rounded-md border-t border-black/5 pt-2 transition-colors dark:border-white/5", overRecent && "bg-accent/60")}
        >
          {recentShortcuts.map(renderShortcut)}
        </div>
      ) : null}
    </>
  )
}