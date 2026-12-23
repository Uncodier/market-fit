"use client"

import type { ReactNode } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { cn } from "@/lib/utils"

/** Announce one pending region, not each decorative placeholder. */
export function AgentLoadingRegion({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  const { t } = useLocalization()
  return <div role="status" aria-busy="true" aria-label={label ?? t("common.loading")}
    className={cn("min-w-0 motion-reduce:[&_.animate-pulse]:animate-none", className)}>
    <div aria-hidden="true">{children}</div>
  </div>
}

export { AgentSkeletonToolbar } from "./AgentSkeletonToolbar"
