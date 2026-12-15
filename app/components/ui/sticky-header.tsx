"use client"

import { cn } from "@/lib/utils"
import { ReactNode, useRef } from "react"
import { useLayout } from "@/app/context/LayoutContext"
import { usePathname, useSearchParams } from 'next/navigation'
import { useCommandK } from "@/app/hooks/use-command-k"
import { useIsMobile } from "@/app/hooks/use-mobile-view"
import { Input } from "./input"
import { Search } from "./icons"
import { stickyHeaderBorderClassName, stickyHeaderSelectClassName } from "./sticky-header-styles"

interface StickyHeaderProps {
  children: ReactNode
  className?: string
  style?: React.CSSProperties
  isLayoutCollapsed?: boolean
  showSearch?: boolean
  onSearch?: (value: string) => void
  searchValue?: string
  searchPlaceholder?: string
}

export function StickyHeader({
  children, 
  className, 
  style,
  isLayoutCollapsed: propIsLayoutCollapsed,
  showSearch = false,
  onSearch,
  searchValue = "",
  searchPlaceholder = "Search..."
}: StickyHeaderProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isArtifact = searchParams.get("artifact") === "true";
  const layoutContext = useLayout();
  const isMobile = useIsMobile();
  const searchInputRef = useRef<HTMLInputElement>(null);
  
  // Use the command+k hook
  useCommandK();

  if (isArtifact) {
    return null;
  }
  
  // Prefer the layout context when available, otherwise use the prop.
  const sidebarWidth = layoutContext?.sidebarWidth ?? ((layoutContext?.isLayoutCollapsed ?? propIsLayoutCollapsed) ? 64 : 256);
  
  // Desktop needs fixed positioning on routes whose parents prevent sticky positioning.
  const useFixedPosition = !isMobile && (pathname?.startsWith('/robots') || pathname?.startsWith('/chat') || pathname?.startsWith('/people'));
  const sidebarLeft = isMobile ? 0 : sidebarWidth;
  
  return (
    <div
      data-toolbar-font
      className={cn(
        "flex shrink-0 items-center p-0",
        "bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/80",
        stickyHeaderBorderClassName,
        "z-[150]",
        useFixedPosition ? "static md:fixed transition-all duration-300 ease-in-out" : "static md:sticky",
        "md:top-[var(--topbar-height,64px)] min-h-[var(--workspace-header-height)]",
        stickyHeaderSelectClassName,
        className
      )}
      style={{
        ...(useFixedPosition && !pathname?.startsWith('/people') ? { left: 0, right: 0, paddingLeft: sidebarLeft } : {}),
        ...style
      }}
    >
      <div className={cn(
        "transition-[padding] duration-300 ease-in-out w-full flex items-center h-full max-w-full overflow-hidden",
        "px-4 lg:px-8"
      )}>
        <div className="flex-1 w-full max-w-full overflow-hidden h-full flex items-center justify-start">
          {showSearch && (
            <div className="relative w-64 mb-4">
              <Input
                ref={searchInputRef}
                type="text"
                placeholder={searchPlaceholder}
                className="w-full pl-8"
                value={searchValue}
                onChange={(e) => onSearch?.(e.target.value)}
                data-command-k-input
              />
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <kbd className="pointer-events-none absolute right-2 top-2.5 hidden h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium opacity-100 sm:flex">
                <span className="text-xs">⌘</span>K
              </kbd>
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  )
} 