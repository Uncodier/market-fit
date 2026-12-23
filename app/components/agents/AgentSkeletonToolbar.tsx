import type { ReactNode } from "react"
import { stickyHeaderBorderClassName } from "@/app/components/ui/sticky-header-styles"

/** Keep the toolbar footprint without mounting navigation, shortcuts or layout listeners. */
export function AgentSkeletonToolbar({ children }: { children: ReactNode }) {
  return <div className={`flex min-h-[var(--workspace-header-height)] w-full min-w-0 flex-wrap items-center gap-3 bg-background px-4 py-3 lg:px-8 ${stickyHeaderBorderClassName}`}>
    {children}
  </div>
}
