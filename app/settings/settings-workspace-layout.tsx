"use client"

import { useRef, type ReactNode } from "react"
import { ModuleImage } from "@/app/components/navigation/ModuleImage"
import { Button } from "@/app/components/ui/button"
import { ChevronDown, PanelLeftOpen } from "@/app/components/ui/icons"
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/app/components/ui/sheet"
import { Skeleton } from "@/app/components/ui/skeleton"
import { useLocalization } from "@/app/context/LocalizationContext"
import { cn } from "@/lib/utils"
import type { SettingsNavigationItem } from "./settings-navigation"
import styles from "./settings-workspace-layout.module.css"

const sidebarTitle = "px-3 pb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
const sidebarList = "space-y-2"

type SettingsSidebarProps = {
  items: SettingsNavigationItem[]
  activeSegment: string
  loading: boolean
  onSelect: (segment: string) => void
}

function SettingsSectionList({ items, activeSegment, onSelect, label, inSheet = false }:
  Omit<SettingsSidebarProps, "loading"> & { label: string; inSheet?: boolean }) {
  return <nav aria-label={label}>
    <ul className={sidebarList}>
      {items.map(({ value, label, navKey }) => {
        const current = activeSegment === value
        const item = <button type="button" title={label} aria-current={current ? "page" : undefined}
          onClick={() => { if (!current) onSelect(value) }}
          className={cn(
            "block w-full rounded-md px-3 py-1.5 text-left font-inter text-[11.3px] font-normal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            inSheet ? "min-h-11" : "min-h-9",
            current ? "bg-primary/10 text-primary" : "hover:bg-muted",
          )}>
          <span className="flex w-full items-center gap-2.5 text-left">
            <span aria-hidden="true" className="inline-flex shrink-0"><ModuleImage area="settings" itemKey={navKey} title={label} className="size-6 rounded-md" /></span>
            <span className="min-w-0 truncate">{label}</span>
          </span>
        </button>
        return <li key={value}>{inSheet ? <SheetClose asChild>{item}</SheetClose> : item}</li>
      })}
    </ul>
  </nav>
}

export function SettingsWorkspaceLayout({ sidebar, children }: { sidebar?: SettingsSidebarProps; children: ReactNode }) {
  const { t } = useLocalization()
  const frame = useRef<HTMLDivElement>(null)
  const title = t("layout.sidebar.settings")
  const activeLabel = sidebar?.items.find(item => item.value === sidebar.activeSegment)?.label

  function selectSection(segment: string) {
    // Reset the visible pane whether the document or the workspace help split is scrolling.
    frame.current?.scrollIntoView?.({ block: "start", behavior: "instant" })
    sidebar?.onSelect(segment)
  }

  return <div ref={frame} className={cn("workspace-collection flex min-w-0 scroll-mt-[var(--topbar-height,64px)] bg-background text-foreground", styles.layout)}>
    {sidebar && <aside className={cn("sticky top-[var(--quick-nav-top,var(--topbar-height,64px))] h-[calc(100dvh-var(--topbar-height,64px))] shrink-0 self-start overflow-y-auto overscroll-contain border-r bg-background px-2 pb-4 pt-6", styles.desktop)}
      aria-hidden={sidebar.loading || undefined} data-settings-sidebar>
      <h2 className={sidebarTitle}>{title}</h2>
      {sidebar.loading ? <div className={sidebarList} data-settings-sidebar-loading>
        {sidebar.items.map(({ value }, index) => <div key={value} className="flex h-9 items-center gap-2.5 px-3">
          <Skeleton className="size-6 shrink-0 motion-reduce:animate-none" />
          <Skeleton className={cn("h-3 motion-reduce:animate-none", index % 2 === 0 ? "w-28" : "w-36")} />
        </div>)}
      </div> : <SettingsSectionList items={sidebar.items} activeSegment={sidebar.activeSegment} label={title} onSelect={selectSection} />}
    </aside>}
    <div className="min-w-0 flex-1" data-settings-content>
      {sidebar && <div className={cn("px-4 pt-4", styles.mobile)}>
        {sidebar.loading ? <Skeleton aria-hidden className="h-11 w-40 rounded-full motion-reduce:animate-none" /> : <Sheet>
          <SheetTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="min-h-11 max-w-full gap-2"
              aria-label={activeLabel ? `${title}: ${activeLabel}` : title}>
              <PanelLeftOpen size={16} aria-hidden />
              <span className="min-w-0 truncate">{activeLabel ?? title}</span>
              <ChevronDown size={14} className="text-muted-foreground" aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" aria-describedby={undefined} closeLabel={t("close")}
            className="flex w-[min(90vw,319px)] flex-col gap-0 p-2 pt-6">
            <SheetTitle className={cn(sidebarTitle, "shrink-0 pr-14")}>{title}</SheetTitle>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <SettingsSectionList items={sidebar.items} activeSegment={sidebar.activeSegment} label={title} onSelect={selectSection} inSheet />
            </div>
          </SheetContent>
        </Sheet>}
      </div>}
      {children}
    </div>
  </div>
}