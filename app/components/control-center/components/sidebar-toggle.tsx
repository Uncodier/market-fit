"use client"

import { Button } from "@/app/components/ui/button"
import { PanelLeftClose, PanelLeftOpen } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"

interface SidebarToggleProps {
  isCollapsed: boolean
  onToggle: () => void
}

export function SidebarToggle({ isCollapsed, onToggle }: SidebarToggleProps) {
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={onToggle}
      aria-label={isCollapsed ? "Show categories" : "Hide categories"}
      className={cn(
        "h-8 w-8 rounded-full font-inter fixed top-[21px] z-[1000] transition-all duration-300 ease-in-out hover:bg-muted",
        isCollapsed ? "left-4" : "left-[248px]"
      )}
    >
      {isCollapsed ? (
        <PanelLeftOpen className="h-4 w-4" aria-hidden={true} />
      ) : (
        <PanelLeftClose className="h-4 w-4" aria-hidden={true} />
      )}
    </Button>
  )
} 