import type { ReactNode } from "react"
import type { QuickNavSection } from "@/app/components/ui/quick-nav"
import { cn } from "@/lib/utils"
import { SettingsPageIndex } from "./settings-page-index"
import styles from "./settings-content-layout.module.css"

export function SettingsContentLayout({ children, sections = [], wide = false, scrollContained = false, hidden = false }: {
  children: ReactNode; sections?: QuickNavSection[]; wide?: boolean; scrollContained?: boolean; hidden?: boolean;
}) {
  return <div hidden={hidden} className={cn("bg-background py-8 pb-16 text-foreground", styles.panel, scrollContained && styles.scrollContained)}>
    <div className={cn("mx-auto flex justify-center gap-4", wide ? "max-w-[1640px]" : "max-w-[1200px]")}>
      <div data-settings-form-column className={cn("min-w-0 flex-1 px-4 md:px-16", wide ? "max-w-[1400px]" : "max-w-[880px]", styles.column)}>
        <SettingsPageIndex sections={sections} compact />
        {children}
      </div>
      <SettingsPageIndex sections={sections} />
    </div>
  </div>
}