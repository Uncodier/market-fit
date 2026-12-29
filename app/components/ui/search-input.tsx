"use client"

import React, { forwardRef, useCallback, useEffect, useRef, useState } from "react"
import { Input } from "./input"
import { Search, X } from "./icons"
import { Button } from "./button"
import { ToolbarIconButton } from "./toolbar-icon-button"
import { cn } from "@/lib/utils"

export interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  onSearch?: (value: string) => void
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void
  showShortcut?: boolean
  shortcut?: string
  className?: string
  containerClassName?: string
  clearLabel?: string
  alwaysExpanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}

// The field and its layout box must stay aligned, even in toolbars with responsive height utilities.
const searchHeightClass = "!h-10"

const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  ({ 
    onSearch, 
    onChange,
    showShortcut = true, 
    shortcut = "K", 
    placeholder = "Buscar...", 
    className,
    containerClassName,
    clearLabel = "Clear search",
    value,
    alwaysExpanded = false,
    onExpandedChange,
    ...props 
  }, ref) => {
    const localRef = useRef<HTMLInputElement>(null)
    const actualRef = ref || localRef

    // Expand state
    const hasValue = value !== undefined && value !== null && value !== ""
    const [isExpanded, setIsExpanded] = useState(alwaysExpanded || hasValue)
    const hoverPreview = useRef(false)
    const blurTimer = useRef<number | undefined>(undefined)
    const focusTimer = useRef<number | undefined>(undefined)

    useEffect(() => () => {
      window.clearTimeout(blurTimer.current)
      window.clearTimeout(focusTimer.current)
    }, [])

    const updateExpanded = useCallback((expanded: boolean) => {
      window.clearTimeout(blurTimer.current)
      window.clearTimeout(focusTimer.current)
      hoverPreview.current = false
      setIsExpanded(expanded)
      onExpandedChange?.(expanded)
    }, [onExpandedChange])

    // Expand automatically if a value is set from outside or if alwaysExpanded changes
    useEffect(() => {
      if (alwaysExpanded && !isExpanded) {
        updateExpanded(true)
      } else if (hasValue && !isExpanded) {
        updateExpanded(true)
      }
    }, [hasValue, isExpanded, alwaysExpanded, updateExpanded])

    const expandAndFocus = useCallback(() => {
      updateExpanded(true)
      focusTimer.current = window.setTimeout(() => {
        if (typeof actualRef !== 'function') actualRef.current?.focus()
      }, 50)
    }, [actualRef, updateExpanded])

    // Command+K or Ctrl+K
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === shortcut.toLowerCase()) {
          e.preventDefault()
          expandAndFocus()
        }
      }

      window.addEventListener("keydown", handleKeyDown)
      return () => window.removeEventListener("keydown", handleKeyDown)
    }, [shortcut, expandAndFocus])

    // Configurar el atributo para que useCommandK pueda encontrarlo
    useEffect(() => {
      if (typeof actualRef !== 'function' && actualRef && actualRef.current) {
        actualRef.current.setAttribute('data-command-k-input', 'true')
      }
    }, [actualRef])

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      // Llamar a onSearch si se proporciona
      onSearch?.(e.target.value)
      
      // También propagar el evento onChange original si se proporciona
      onChange?.(e)
    }

    const handleClear = () => {
      const e = { target: { value: '' } } as React.ChangeEvent<HTMLInputElement>
      handleInputChange(e)
      if (!alwaysExpanded) {
        updateExpanded(false)
      }
    }

    const expandedWidthClass = containerClassName || "w-44 sm:w-64"
    return (
      <div
        onPointerEnter={event => {
          if (event.pointerType !== "mouse" || alwaysExpanded || hasValue || props.disabled) return
          if (event.currentTarget.contains(document.activeElement)) return
          window.clearTimeout(blurTimer.current)
          if (!isExpanded) updateExpanded(true)
          hoverPreview.current = true
        }}
        onPointerLeave={event => {
          if (event.pointerType !== "mouse" || !hoverPreview.current) return
          hoverPreview.current = false
          const input = event.currentTarget.querySelector("input")
          if (!alwaysExpanded && !hasValue && !input?.value && !event.currentTarget.contains(document.activeElement)) {
            updateExpanded(false)
          }
        }}
        className={cn(
          "relative shrink-0 transition-[width] duration-300 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          isExpanded ? expandedWidthClass : "w-10",
          searchHeightClass
        )}
      >
        {/* Collapsed State: Button */}
        <div 
          aria-hidden={isExpanded || undefined}
          className={cn(
            "absolute right-0 top-1/2 -translate-y-1/2 h-10 w-10 transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none",
            isExpanded
              ? "opacity-0 scale-90 translate-x-1 pointer-events-none"
              : "opacity-100 scale-100 translate-x-0 delay-150"
          )}
        >
          <ToolbarIconButton
            type="button"
            variant="secondary"
            className="h-10 w-10 rounded-full"
            onClick={expandAndFocus}
            label={props["aria-label"] || placeholder || "Search"}
            tabIndex={isExpanded ? -1 : undefined}
          >
            <Search className="h-4 w-4" aria-hidden />
          </ToolbarIconButton>
        </div>

        {/* Expanded State: Input */}
        <div 
          aria-hidden={!isExpanded || undefined}
          className={cn(
            "absolute right-0 inset-y-0 w-full flex origin-right items-center transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
            isExpanded
              ? "opacity-100 scale-100 translate-x-0 delay-75"
              : "opacity-0 scale-[0.98] translate-x-1 pointer-events-none"
          )}
        >
          <Input
            ref={actualRef}
            type="text"
            value={value}
            placeholder={placeholder}
            data-search-field=""
            className={cn("w-full pr-16", className, searchHeightClass)}
            icon={<Search className="h-4 w-4 text-muted-foreground" />}
            iconPosition="left"
            onChange={handleInputChange}
            {...props}
            onFocus={event => {
              window.clearTimeout(blurTimer.current)
              hoverPreview.current = false
              props.onFocus?.(event)
            }}
            onBlur={(e) => {
              window.clearTimeout(focusTimer.current)
              const input = e.currentTarget
              if (!hasValue && !input.value && !alwaysExpanded) {
                blurTimer.current = window.setTimeout(() => {
                  if (!input.value) updateExpanded(false)
                }, 150)
              }
              props.onBlur?.(e)
            }}
            tabIndex={isExpanded ? props.tabIndex : -1}
          />
          {showShortcut && !hasValue && (
            <kbd className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 hidden h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium opacity-100 sm:flex z-20">
              <span className="text-xs">⌘</span>{shortcut}
            </kbd>
          )}
          {hasValue && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute inset-y-0 right-1 z-20 my-auto h-7 w-7 text-muted-foreground opacity-100 hover:text-foreground"
              onClick={handleClear}
              aria-label={clearLabel}
              data-toolbar-icon-action="off"
            >
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>
      </div>
    )
  }
)

SearchInput.displayName = "SearchInput"

export { SearchInput } 