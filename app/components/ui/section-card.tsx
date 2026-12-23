"use client"

import * as React from "react"
import { SectionCardFrameFooter } from "./section-card-frame"
import { Button } from "@/app/components/ui/button"

export function isSectionDirty(
  dirtyFields: object | undefined,
  paths: string | string[]
): boolean {
  if (!dirtyFields) return false
  const list = Array.isArray(paths) ? paths : [paths]
  return list.some((path) => {
    const parts = path.split(".")
    let current: unknown = dirtyFields
    for (const part of parts) {
      if (!current || typeof current !== "object") return false
      current = (current as Record<string, unknown>)[part]
    }
    if (current === true) return true
    if (current && typeof current === "object") {
      return Object.keys(current as object).length > 0
    }
    return false
  })
}

export function snapshotsDiffer(a: unknown, b: unknown) {
  return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)
}

interface SectionCardFooterProps extends React.HTMLAttributes<HTMLDivElement> {
  dirty?: boolean
  saving?: boolean
  onSave?: () => void
  saveLabel?: React.ReactNode
  savingLabel?: React.ReactNode
  saveDisabled?: boolean
}

const SectionCardFooter = React.forwardRef<HTMLDivElement, SectionCardFooterProps>(
  (
    {
      className,
      children,
      dirty,
      saving,
      onSave,
      saveLabel = "Save",
      savingLabel = "Saving...",
      saveDisabled,
      ...props
    },
    ref
  ) => {
    const showSave = typeof onSave === "function"
    const disabled =
      saveDisabled !== undefined
        ? saveDisabled
        : Boolean(saving) || (typeof dirty === "boolean" && !dirty)

    return (
      <SectionCardFrameFooter ref={ref} className={className} {...props}>
        {children}
        {showSave ? (
          <Button type="button" variant="outline" size="sm" onClick={onSave} disabled={disabled}>
            {saving ? savingLabel : saveLabel}
          </Button>
        ) : null}
      </SectionCardFrameFooter>
    )
  }
)
SectionCardFooter.displayName = "SectionCardFooter"

export { SectionCard, SectionCardHeader, SectionCardTitle, SectionCardDescription, SectionCardContent, sectionCardShellClassName } from "./section-card-frame"
export type { SectionCardHeaderProps } from "./section-card-frame"
export { SectionCardFooter }
export type { SectionCardFooterProps }
