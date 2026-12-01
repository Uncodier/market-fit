"use client"

import { cn } from "@/lib/utils"
import { Command, type LucideIcon } from "@/app/components/ui/icons"
import { NavigationLink } from "./NavigationLink"
import { MenuAvatar, MenuAvatarImage, MenuAvatarFallback } from "../ui/menu-avatar"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip"
import { useRef, useState } from "react"
import { useTheme } from "@/app/context/ThemeContext"
import { ModuleVariant } from "@/app/config/module-visuals"
import type { WorkspaceArea } from "@/app/config/navigation-areas"
import { ModuleImage } from "./ModuleImage"
import { SIDEBAR_HEADER_SECTION_CLASS, SIDEBAR_ICON_CLASS, SIDEBAR_ICON_SIZE, SIDEBAR_ROW_HEIGHT, SIDEBAR_TILE_CLASS } from "./sidebar-metrics"

// Wrapper component for emoji icons with grayscale filter that adapts to theme
interface EmojiIconProps {
  emoji: string
  className?: string
  intensity?: number // 0-1, where 1 is full grayscale, 0 is no filter
  isActive?: boolean
  isCollapsed?: boolean
  /** Slightly different tile background for sidebar section headers */
  tone?: "default" | "section"
}

export function EmojiIcon({
  emoji,
  className,
  intensity = 1,
  isActive = false,
  isCollapsed = false,
  tone = "default",
}: EmojiIconProps) {
  const { isDarkMode } = useTheme()
  const section = tone === "section"

  const emojiSize = "text-xl"

  const collapsedInactive = isDarkMode
    ? section
      ? "border-gray-700/50 bg-gray-800/30"
      : "border-gray-700/50 bg-gray-800/30"
    : section
      ? "border-gray-300/55 bg-white/35"
      : "border-gray-300/50 bg-gray-100/50"

  const collapsedActive = isDarkMode
    ? section
      ? "border-gray-500/50 bg-gray-700/50"
      : "border-white/20 bg-white/10"
    : section
      ? "border-gray-400/40 bg-gray-200/50"
      : "border-white/30 bg-white/20"

  const expandedInactive = isDarkMode
    ? section
      ? "border-gray-700/50 bg-gray-800/30"
      : "border-gray-700/50 bg-gray-800/30"
    : section
      ? "border-gray-300/55 bg-white/35"
      : "border-gray-300/50 bg-gray-100/50"

  const expandedActive = isDarkMode
    ? section
      ? "border-gray-500/50 bg-gray-700/50"
      : "border-white/20 bg-white/10"
    : section
      ? "border-gray-400/40 bg-gray-200/50"
      : "border-white/30 bg-white/20"
  
  // Collapsed sidebar: framed emoji (narrow rail)
  if (isCollapsed) {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-md border flex-shrink-0",
          SIDEBAR_ICON_CLASS,
          isActive ? collapsedActive : collapsedInactive,
          className
        )}
      >
        <span className={cn("leading-none", emojiSize)}>{emoji}</span>
      </span>
    )
  }
  
  // In expanded mode, show emoji with container
  return (
    <span 
      className={cn(
        "inline-flex items-center justify-center",
        "rounded-md",
        "border",
        SIDEBAR_ICON_CLASS,
        "flex-shrink-0",
        isActive ? expandedActive : expandedInactive,
        className
      )}
      style={{
        transition: 'all 0.2s ease-in-out',
        lineHeight: 1
      }}
    >
      <span 
        className={cn("leading-none", emojiSize)}
        style={{
          display: 'inline-block',
          lineHeight: 1,
          verticalAlign: 'middle'
        }}
      >
        {emoji}
      </span>
    </span>
  )
}

import { AnimatedIcon } from "./AnimatedIcon"

interface MenuItemProps {
  href: string
  id?: string
  icon?: LucideIcon
  customIcon?: React.ReactNode
  emoji?: string
  title: string
  subtitle?: string
  shortcut?: string
  avatarUrl?: string
  isActive?: boolean
  isCollapsed?: boolean
  visual?: ModuleVariant
  moduleImage?: {
    area: WorkspaceArea
    itemKey: string
  }
  children?: React.ReactNode
  className?: string
  variant?: "row" | "header"
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void
}

export function MenuItem({ 
  href, 
  id,
  icon: Icon, 
  customIcon,
  emoji,
  title, 
  subtitle,
  shortcut,
  avatarUrl,
  isActive, 
  isCollapsed,
  visual,
  moduleImage,
  children,
  className,
  variant = "row",
  onClick
}: MenuItemProps) {
  const isHeader = variant === "header"
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [tooltipState, setTooltipState] = useState({ collapsed: isCollapsed, open: false })
  if (tooltipState.collapsed !== isCollapsed) {
    setTooltipState({ collapsed: isCollapsed, open: false })
  }
  const setTooltipOpen = (open: boolean) => {
    setTooltipState({ collapsed: isCollapsed, open: Boolean(isCollapsed && open) })
  }

  const shortcutHint = shortcut ? (
    <kbd
      aria-label={`Command+${shortcut}`}
      className={cn(
        "pointer-events-none inline-flex h-5 shrink-0 select-none items-center justify-center gap-1 self-center rounded border px-1.5 font-mono text-[10px] font-medium leading-none",
        isActive && !isCollapsed
          ? visual
            ? "border-current bg-transparent text-inherit"
            : "border-primary-foreground bg-primary-foreground text-primary [&_svg]:!text-primary [&_span]:!text-primary"
          : "border-border bg-muted text-muted-foreground"
      )}
    >
      <Command size={12} />
      <span className="block leading-none">{shortcut}</span>
    </kbd>
  ) : null

  const content = (
    <>
      <div className={cn(
        "flex items-center justify-center flex-shrink-0",
        SIDEBAR_ICON_CLASS
      )}>
        {customIcon ? customIcon : avatarUrl ? (
          <MenuAvatar className={SIDEBAR_ICON_CLASS}>
            <MenuAvatarImage src={avatarUrl} alt={title} />
            <MenuAvatarFallback>
              {title.split(' ').map(word => word[0]).join('').toUpperCase()}
            </MenuAvatarFallback>
          </MenuAvatar>
        ) : emoji ? (
          <EmojiIcon emoji={emoji} isActive={isActive} isCollapsed={isCollapsed} />
        ) : moduleImage ? (
          <ModuleImage
            key={moduleImage.itemKey}
            area={moduleImage.area}
            itemKey={moduleImage.itemKey}
            title={title}
            className={cn(
              SIDEBAR_TILE_CLASS,
              isActive && !isCollapsed && "ring-1 ring-white/40",
            )}
          />
        ) : Icon && (
          <AnimatedIcon 
            icon={Icon} 
            size={22}
            strokeWidth={2} 
            color={isActive && visual ? visual.ink : undefined} 
          />
        )}
      </div>
      
      <div
        className={cn(
          "flex min-w-0 flex-col justify-center overflow-hidden transition-[opacity,transform,flex-grow] duration-300 ease-in-out motion-reduce:transition-none",
          isCollapsed ? "w-0 flex-grow-0 -translate-x-2 opacity-0" : "flex-1 translate-x-0 opacity-100"
        )}
        aria-hidden={isCollapsed}
        style={{ fontSize: "11.3px", lineHeight: 1 }}
      >
        <span
          className="block truncate whitespace-nowrap transition-colors duration-200"
          style={{ 
            lineHeight: "normal",
            color: isActive && visual ? visual.ink : undefined 
          }}
        >
          {title}
          {subtitle ? (
            <span
              className={cn(
                "text-[9.7px] font-normal",
                isActive ? "text-white/70" : "text-gray-400"
              )}
            >
              {" "}
              {subtitle}
            </span>
          ) : null}
        </span>
      </div>

      {(shortcutHint || children) && !isCollapsed && (
        <div className="ml-auto flex shrink-0 self-center items-center gap-2">
          {children}
          {shortcutHint}
        </div>
      )}
    </>
  )

  const linkContent = (
    <NavigationLink
      id={id}
      ref={linkRef}
      href={href}
      aria-keyshortcuts={shortcut ? `Meta+${shortcut} Control+${shortcut}` : undefined}
      className={cn(
        "sidebar-menu-item-link mx-auto flex items-center text-sm transition-[width,padding,gap,background-color,color,border-radius] duration-300 ease-in-out motion-reduce:transition-none relative group font-inter",
        isHeader
          ? cn(SIDEBAR_HEADER_SECTION_CLASS, "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", isCollapsed ? "justify-center" : "pl-5 pr-6")
          : isCollapsed
          ? isActive
             ? cn("font-inter justify-center mx-auto h-10 w-10 shrink-0", avatarUrl ? "rounded-full" : "rounded-xl")
             : cn("justify-center mx-auto h-10 w-10 shrink-0", avatarUrl ? "rounded-full" : "rounded-xl")
          : cn(
              "min-w-0 rounded-xl justify-start h-10 w-full shrink-0",
              children ? "overflow-visible" : "overflow-hidden"
            ),
        isActive
          ? visual
            ? "font-medium"
            : isCollapsed
              ? "text-primary"
              : "bg-primary text-primary-foreground [&_svg]:text-primary-foreground [&_span]:text-primary-foreground"
          : visual
            ? "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground"
            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        className
      )}
      style={{ 
        ...(!isHeader && {
          height: SIDEBAR_ROW_HEIGHT,
          paddingLeft: isCollapsed ? 0 : 4,
          paddingRight: isCollapsed ? 0 : 8,
          paddingTop: (SIDEBAR_ROW_HEIGHT - SIDEBAR_ICON_SIZE) / 2,
          paddingBottom: (SIDEBAR_ROW_HEIGHT - SIDEBAR_ICON_SIZE) / 2,
        }),
        gap: isCollapsed ? 0 : 12,
        fontSize: '11.3px',
        ...(isActive && visual ? {
          backgroundColor: isCollapsed ? "transparent" : `color-mix(in srgb, ${visual.accent} 12%, transparent)`,
          color: visual.ink,
        } : {})
      }}
      onClick={onClick}
      onFocus={(event) => {
        if (event.target === event.currentTarget && event.currentTarget.matches(":focus-visible")) {
          setTooltipOpen(true)
        }
      }}
      onBlur={() => setTooltipOpen(false)}
    >
      {isActive && (
            <span
              aria-hidden="true"
              data-sidebar-selection-indicator
              className={cn(
                "pointer-events-none absolute inset-y-0 w-[3px] rounded-full border-r-[3px] border-primary transition-[opacity,transform] duration-300 ease-in-out motion-reduce:transition-none",
                isHeader ? "right-0" : "-right-3",
                isCollapsed ? "scale-y-100 opacity-100" : "scale-y-75 opacity-0"
              )}
              style={visual ? { borderRightColor: visual.accent } : undefined}
            />
      )}
          <TooltipProvider delayDuration={100}>
            <Tooltip open={Boolean(isCollapsed && tooltipState.collapsed === isCollapsed && tooltipState.open)} onOpenChange={setTooltipOpen}>
              <TooltipTrigger
                asChild
                onPointerMove={(event) => {
                  if (!isCollapsed) event.preventDefault()
                }}
                onFocus={(event) => {
                  if (!isCollapsed) event.preventDefault()
                }}
              >
                <div
                  className={cn("w-full h-full min-w-0 flex items-center p-0 m-0", isCollapsed ? "justify-center" : "justify-start")}
                  style={{ gap: "inherit" }}
                >{content}</div>
              </TooltipTrigger>
              <TooltipContent 
                side="right" 
                align="start" 
                className="flex flex-col gap-1 bg-popover text-popover-foreground dark:border-white/5 border-black/5 shadow-lg z-[9999]"
                sideOffset={5}
              >
                <div className="flex items-center gap-3">
                  <p className="font-medium">{title}</p>
                  {shortcutHint}
                </div>
                {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          {children && isCollapsed && (
            <div className="absolute -top-1.5 -right-2 z-10">{children}</div>
          )}
    </NavigationLink>
  )

  return linkContent
} 