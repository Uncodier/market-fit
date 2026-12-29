"use client"

import type { ReactNode } from "react"
import { Button } from "@/app/components/ui/button"
import { Check, X } from "@/app/components/ui/icons"
import { snapshotsDiffer } from "@/app/components/ui/section-card"
import type { CatalogItem } from "@/app/types"

type Metadata = NonNullable<CatalogItem["metadata"]>

const groupFields = {
  pricing: ["dynamic_pricing"],
  storefront: ["show_available_inventory", "show_buyers"],
  marketing: ["gallery", "videos", "hashtags", "specs"],
  attributes: ["attributes"],
} as const

export type DetailGroup = keyof typeof groupFields

// A single metadata column backs several independent editors, including other tabs.
export function groupChanges(group: DetailGroup, source: Partial<CatalogItem>, target: Partial<CatalogItem>) {
  const metadata: Metadata = { ...target.metadata }
  for (const key of groupFields[group]) {
    const value = source.metadata?.[key]
    if (value === undefined) delete metadata[key]
    else Object.assign(metadata, { [key]: value })
  }
  return group === "pricing"
    ? { metadata, is_dynamic_price: source.is_dynamic_price, lowest_sale_price: source.lowest_sale_price }
    : { metadata }
}

export interface GroupControls {
  dirty: boolean
  onSave: () => void
  onCancel: () => void
  saving: boolean
}

export function CatalogDetailGroup({ title, controls, children }: {
  title: string
  controls?: GroupControls
  children: ReactNode
}) {
  const actions = controls?.dirty && (
    <div className="flex shrink-0 items-center gap-1">
      <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0" disabled={controls.saving}
        aria-label={`Save ${title.toLowerCase()}`} onClick={controls.onSave}>
        <Check className="h-3.5 w-3.5" />
      </Button>
      <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0" disabled={controls.saving}
        aria-label={`Cancel ${title.toLowerCase()} edit`} onClick={controls.onCancel}>
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  )
  return (
    <section className="min-w-0 border-t border-border/50 pt-5" aria-label={title}>
      <div className="mb-3 flex min-h-7 items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</h2>
        {actions}
      </div>
      <fieldset disabled={controls?.saving} className="min-w-0 space-y-4">{children}</fieldset>
    </section>
  )
}

export function groupChanged(group: DetailGroup, item: CatalogItem, form: Partial<CatalogItem>) {
  if (group === "pricing" && (item.is_dynamic_price !== form.is_dynamic_price || item.lowest_sale_price !== form.lowest_sale_price)) return true
  return groupFields[group].some(key => item.metadata?.[key] !== form.metadata?.[key] && snapshotsDiffer(item.metadata?.[key], form.metadata?.[key]))
}