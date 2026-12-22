'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from '@/app/components/ui/icons'

interface CollapsibleFieldProps {
  title: string
  children: ReactNode
  defaultOpen?: boolean
  countBadge?: number
  onClear?: () => void
  clearLabel?: string
  onOpenChange?: (open: boolean) => void
}

export function CollapsibleField({ title, children, defaultOpen = true, countBadge, onClear, onOpenChange, clearLabel = 'Clear' }: CollapsibleFieldProps) {
  const [state, setState] = useState({ initial: defaultOpen, open: defaultOpen })
  if (state.initial !== defaultOpen) setState({ initial: defaultOpen, open: defaultOpen })
  const open = state.open
  const handleToggle = () => {
    const newOpen = !open
    setState({ initial: defaultOpen, open: newOpen })
    onOpenChange?.(newOpen)
  }
  return (
    <div className="rounded-lg border border-border/30 bg-muted/40 transition-colors hover:bg-muted/70 hover:border-border">
      <div
        className="relative flex items-center justify-between gap-1 px-4 py-3 cursor-pointer"
        onClick={handleToggle}
      >
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-sm font-medium text-foreground">
            <button type="button" aria-expanded={open} className="text-left after:absolute after:inset-0">{title}</button>
          </h3>
          {typeof countBadge === "number" && countBadge > 0 && (
            <div className="flex items-center gap-1">
              <span className="text-xs rounded-full border border-border/40 px-2 py-0.5 text-muted-foreground bg-background/60">
                {countBadge}
              </span>
              {onClear && (
                <button
                  type="button"
                  className="relative text-xs rounded-full border border-border/40 px-2 py-0.5 text-muted-foreground hover:bg-muted"
                  onClick={(e) => { e.stopPropagation(); onClear() }}
                  aria-label={`${clearLabel} ${title}`}
                >
                  {clearLabel}
                </button>
              )}
            </div>
          )}
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        )}
      </div>
      {open && (
        <div className="px-4 py-3 border-t border-border/30 bg-background/40">
          {children}
        </div>
      )}
    </div>
  )
}