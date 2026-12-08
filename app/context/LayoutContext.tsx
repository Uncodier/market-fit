"use client"

import { createContext, useContext, ReactNode, useState } from 'react'
import { SIDEBAR_RAIL_WIDTH } from '@/app/components/navigation/sidebar-metrics'

export type RobotsViewMode = "agent" | "imprenta" | "workflow"

interface LayoutContextType {
  isLayoutCollapsed: boolean
  sidebarWidth: number
  /** Agents vs Imprenta vs Workflow canvas */
  robotsViewMode: RobotsViewMode
  setRobotsViewMode: (mode: RobotsViewMode) => void
}

const LayoutContext = createContext<LayoutContextType | undefined>(undefined)

interface LayoutProviderProps {
  children: ReactNode
}

export function useLayout() {
  const context = useContext(LayoutContext)
  if (context === undefined) {
    throw new Error('useLayout must be used within a LayoutProvider')
  }
  return context
}

function readInitialRobotsViewMode(): RobotsViewMode {
  if (typeof window === "undefined") return "agent"
  try {
    const path = window.location.pathname
    if (path === "/robots" || path.startsWith("/robots/")) {
      const sp = new URLSearchParams(window.location.search)
      if (sp.get("mode") === "imprenta") return "imprenta"
      if (sp.get("mode") === "workflow") return "workflow"
    }
  } catch {
    /* ignore */
  }
  return "agent"
}

export function LayoutProvider({ children }: LayoutProviderProps) {
  const [robotsViewMode, setRobotsViewMode] = useState<RobotsViewMode>(readInitialRobotsViewMode)

  return (
    <LayoutContext.Provider
      value={{
        isLayoutCollapsed: true,
        sidebarWidth: SIDEBAR_RAIL_WIDTH,
        robotsViewMode,
        setRobotsViewMode,
      }}
    >
      {children}
    </LayoutContext.Provider>
  )
} 