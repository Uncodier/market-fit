"use client"

import { useEffect, useRef, useState, type CSSProperties } from "react"
import { Button } from "@/app/components/ui/button"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/app/components/ui/tooltip"
import type { LucideIcon } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"

export type InlineOption<T extends string> = { value: T; label: string; icon: LucideIcon }

export function InlineOptionSelector<T extends string>({ value: currentValue, onChange, options, label: groupLabel, collapsedIcon, kind, disabled, appearance = "default" }: {
  value: T
  kind: "view" | "sort" | "recording"
  appearance?: "default" | "black"
  label: string
  collapsedIcon?: LucideIcon
  disabled?: boolean
  onChange: (value: T) => void
  options: readonly InlineOption<T>[]
}) {
  // Keep the original trigger at the right edge until focus leaves, even if the selection changes.
  const [anchor, setAnchor] = useState<T | null>(null)
  const group = useRef<HTMLDivElement>(null)
  const open = !disabled && anchor !== null
  const expand = () => { if (!disabled) setAnchor(previous => previous ?? currentValue) }

  if (disabled && anchor !== null) setAnchor(null)

  useEffect(() => {
    if (!open) return
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !group.current?.contains(event.target)) setAnchor(null)
    }
    document.addEventListener("pointerdown", dismissOutside)
    return () => document.removeEventListener("pointerdown", dismissOutside)
  }, [open])

  const pinned = options.find(option => option.value === anchor) ?? options.find(option => option.value === currentValue) ?? options[0]
  if (!pinned) return null
  const visible = open ? [...options.filter(option => option !== pinned), pinned] : [pinned]
  return (
    <div ref={group} role="group" aria-label={groupLabel} data-inline-selector={kind} data-expanded={open}
      style={{ "--options": options.length } as CSSProperties}
      className={cn("inline-flex shrink-0 items-center justify-end overflow-hidden rounded-full w-[var(--option-size)] data-[expanded=true]:w-[calc(var(--option-size)*var(--options))] motion-safe:transition-[width] motion-safe:duration-150",
        appearance === "black" ? "bg-black ring-1 ring-white/25 [--option-size:3rem] md:[--option-size:2rem]" : "bg-secondary [--option-size:2.5rem] md:[--option-size:2.25rem]")}
      onPointerEnter={event => { if (event.pointerType === "mouse") expand() }}
      onPointerLeave={event => {
        if (event.pointerType === "mouse" && !event.currentTarget.contains(document.activeElement)) setAnchor(null)
      }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setAnchor(null) }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          group.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
          setAnchor(null)
          event.preventDefault()
          return
        }
        if (!["ArrowLeft", "ArrowRight", "ArrowDown", "Home", "End"].includes(event.key)) return
        event.preventDefault()
        if (!open) { expand(); return }
        const buttons = Array.from(event.currentTarget.querySelectorAll("button"))
        const index = buttons.findIndex(button => button === event.target)
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
          : (index + (event.key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length
        buttons[next]?.focus()
      }}>
      <TooltipProvider delayDuration={200}>
        {visible.map(({ value, label, icon: OptionIcon }) => {
          const Icon = !open && collapsedIcon ? collapsedIcon : OptionIcon
          const triggerLabel = !open && collapsedIcon ? groupLabel : label
          return (
            <Tooltip key={value}>
              <TooltipTrigger asChild>
                <Button type="button" size="icon" variant="secondary" disabled={disabled} data-toolbar-icon-action="off"
                  className={cn("h-[var(--option-size)] w-[var(--option-size)] data-[selected=true]:ring-1 data-[selected=true]:ring-inset",
                    appearance === "black" ? "bg-black text-white/70 aria-pressed:text-white data-[selected=true]:ring-white/60 enabled:hover:bg-black enabled:hover:text-white focus-visible:ring-white" : "aria-pressed:text-foreground data-[selected=true]:bg-background data-[selected=true]:ring-border enabled:hover:bg-accent")}
                  aria-label={triggerLabel} aria-description={!open && collapsedIcon ? label : undefined}
                  aria-pressed={value === currentValue}
                  aria-expanded={value === pinned.value ? open : undefined}
                  data-selected={open && value === currentValue || undefined}
                  onClick={event => {
                    event.currentTarget.focus()
                    expand()
                    if (value !== currentValue) onChange(value)
                  }}>
                  <Icon className="h-4 w-4" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{!open && collapsedIcon ? `${groupLabel}: ${label}` : label}</TooltipContent>
            </Tooltip>
          )
        })}
      </TooltipProvider>
    </div>
  )
}
