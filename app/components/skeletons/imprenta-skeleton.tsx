"use client"

import { ImprentaShape } from "./imprenta-shape"
import { imprentaModeOptions } from "@/app/lib/imprenta-mode-layout"
import { useCanvasFeatures } from "@/app/canvas/use-canvas-features"
import { useLayout } from "@/app/context/LayoutContext"
import { useIsMobile } from "@/app/hooks/use-mobile-view"

export function ImprentaSkeleton() {
  const { sidebarWidth: desktopSidebarWidth } = useLayout()
  const isMobile = useIsMobile()
  const sidebarWidth = isMobile ? 0 : desktopSidebarWidth
  /** ImprentaPanel uses width calc(100% + sidebarWidth) and negative marginLeft; flex-center is offset from the visible viewport. */
  const viewportRecenterPx = sidebarWidth / 2

  const modes = imprentaModeOptions(useCanvasFeatures().editor)
  return <ImprentaShape viewportRecenterPx={viewportRecenterPx} count={modes.length} />
}
