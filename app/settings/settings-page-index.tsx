"use client"

import { useRef } from "react"
import { Button } from "@/app/components/ui/button"
import { PanelRightOpen } from "@/app/components/ui/icons"
import { QuickNav, type QuickNavSection } from "@/app/components/ui/quick-nav"
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/app/components/ui/sheet"
import { useLocalization } from "@/app/context/LocalizationContext"
import { cn } from "@/lib/utils"
import styles from "./settings-content-layout.module.css"

function IndexLinks({ sections, onSelect, nested = false }: {
  sections: QuickNavSection[]; onSelect: (id: string) => void; nested?: boolean;
}) {
  return <ul className={nested ? "ml-4 border-l pl-2" : "space-y-0.5"}>
    {sections.map(section => <li key={section.id}>
      <SheetClose asChild>
        <button type="button" onClick={() => onSelect(section.id)} className={cn(
          "block min-h-11 w-full rounded-md px-3 py-3 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          nested && "text-muted-foreground",
        )}><span className="block w-full text-left">{section.title}</span></button>
      </SheetClose>
      {!!section.children?.length && <IndexLinks sections={section.children} onSelect={onSelect} nested />}
    </li>)}
  </ul>
}

export function SettingsPageIndex({ sections, compact = false }: { sections: QuickNavSection[]; compact?: boolean }) {
  const { t } = useLocalization()
  const selectedId = useRef<string | null>(null)
  const label = t("onThisPage")
  if (!sections.length) return null
  if (!compact) return <aside aria-label={label} className={styles.index}>
    <QuickNav sections={sections} title={label} className="block w-full flex-1" />
  </aside>

  return <div className={cn("mb-4 flex justify-end", styles.compact)}>
    <Sheet>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="min-h-11 gap-2">
          <PanelRightOpen size={16} aria-hidden />{label}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" aria-describedby={undefined} closeLabel={t("close")}
        onCloseAutoFocus={event => {
          const id = selectedId.current
          selectedId.current = null
          const target = id && document.getElementById(id)
          if (!target) return
          event.preventDefault()
          if (!target.hasAttribute("tabindex")) target.tabIndex = -1
          target.focus({ preventScroll: true })
          target.scrollIntoView?.({ block: "start" })
        }}
        className="flex w-[min(90vw,319px)] flex-col gap-3 px-3 pt-5">
        <SheetTitle className="pr-12">{label}</SheetTitle>
        <nav aria-label={label} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <IndexLinks sections={sections} onSelect={id => { selectedId.current = id }} />
        </nav>
      </SheetContent>
    </Sheet>
  </div>
}