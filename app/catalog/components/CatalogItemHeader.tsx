"use client"

import { PromptImage } from "@/app/components/commerce/PromptImage"
import { StatusDot } from "@/app/components/documents/document-list"
import { Button } from "@/app/components/ui/button"
import { Package, Save } from "@/app/components/ui/icons"
import { ProgressiveStatusBar } from "@/app/components/ui/progressive-status-bar"
import { Input } from "@/app/components/ui/input"
import { useRef, useState } from "react"
import { toast } from "sonner"
import { ResponsiveTabsList, type TabItem } from "@/app/components/ui/responsive-tabs-list"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { useLocalization } from "@/app/context/LocalizationContext"
import { resolveItemImage } from "@/app/lib/image-utils"
import type { CatalogItem } from "@/app/types"
import { availabilityStatus } from "../item-labels"
import { CatalogItemActions } from "./CatalogItemActions"

interface HeaderProps {
  item: CatalogItem | null
  formData: Partial<CatalogItem>
  category?: string
  tabs: TabItem[]
  activeTab: string
  onTabChange: (tab: string) => void
  busy: boolean
  saving: boolean
  onRename: (name: string) => Promise<void>
  onSave: () => void
  onArchive: () => void
  onRestore: () => void
}

export function CatalogItemHeader({
  item, formData, category, tabs, activeTab, onTabChange, busy, saving, onRename, onSave, onArchive, onRestore,
}: HeaderProps) {
  const { t } = useLocalization()
  const title = formData.name?.trim() || item?.name || t("catalog.create.title") || "Add to Catalog"
  const [draft, setDraft] = useState<string | null>(null)
  const renaming = useRef(false)
  const available = item?.availability_mode === "always" ||
    (item?.availability_mode === "manual" && item.availability_status === "available")
  const saveName = async () => {
    if (renaming.current || draft === null) return
    const name = draft.trim()
    if (!name || name === title) return setDraft(null)
    renaming.current = true
    try {
      await onRename(name)
      setDraft(null)
    } catch {
      toast.error("Could not save name")
    } finally {
      renaming.current = false
    }
  }
  const kind = formData.kind === "digital_asset"
    ? t("catalog.create.digitalAsset") || "Digital Asset"
    : formData.kind === "service" ? t("catalog.create.service") || "Service" : t("catalog.create.product") || "Physical Product"
  const subtitle = [kind, category].filter(Boolean).join(" · ")
  const metadata = [formData.sku, item?.parent && `${t("catalog.variants.variantOf") || "Variant of:"} ${item.parent.name}`]
    .filter(Boolean).join(" · ")

  return (
    <>
      <StickyHeader>
        <div className="flex w-full min-w-0 items-center justify-between gap-3">
          <ResponsiveTabsList tabs={tabs} activeTab={activeTab} onTabChange={onTabChange}
            containerClassName="flex-1" className="w-auto max-w-full" aria-label="Catalog sections" />
          {item ? (
            <div role="group" aria-label="Catalog status" className="max-w-[55%] shrink-0 overflow-x-auto">
              <ProgressiveStatusBar<CatalogItem["status"]>
                current={item.status} forwardPath={["active"]} outcomes={["archived"]}
                styles={{ active: "bg-emerald-500", archived: "bg-muted text-muted-foreground border-border" }}
                labels={{
                  active: available ? t("catalog.status.available") || "Available" : t("status.active") || "Active",
                  archived: t("catalog.status.archived") || "Archived",
                }}
                disabled={busy} onChange={status => status === "archived" ? onArchive() : onRestore()}
              />
            </div>
          ) : (
            <Button type="button" size="sm" className="shrink-0 gap-1.5" onClick={onSave} disabled={busy}>
              <Save size={16} />
              {saving ? t("common.saving") || "Saving..." : t("catalog.create.submit") || "Create Item"}
            </Button>
          )}
        </div>
      </StickyHeader>
      <header className="flex min-w-0 flex-col gap-3 px-4 pt-5 lg:flex-row lg:items-start lg:justify-between lg:px-8">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
            {formData.image_url ? (
              <PromptImage src={resolveItemImage({ ...formData, name: title }, "thumb")} alt="" className="h-full w-full object-cover" />
            ) : <Package size={22} />}
          </div>
          <div className="min-w-0">
            {draft !== null ? (
              <Input autoFocus aria-label="Item name" name="name" className="h-8 max-w-sm text-xl font-semibold"
                value={draft} readOnly={busy} maxLength={500} onChange={e => setDraft(e.target.value)}
                onBlur={() => void saveName()} onKeyDown={event => {
                  if (event.key === "Enter") event.currentTarget.blur()
                  if (event.key === "Escape" && !renaming.current) setDraft(null)
                }} />
            ) : (
              <h1 className="truncate text-xl font-semibold leading-tight" title={title}>
                {item ? <button type="button" disabled={busy} className="block max-w-full cursor-text truncate rounded-md text-left text-xl font-semibold leading-tight hover:bg-muted/50"
                  onClick={() => setDraft(title)}>{title}</button> : title}
              </h1>
            )}
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
              {item && !available && item.status === "active" && <StatusDot {...availabilityStatus(item, t)} chip />}
            </div>
            {metadata && <p className="mt-1 truncate text-xs text-muted-foreground/80">{metadata}</p>}
          </div>
        </div>
        {item && <CatalogItemActions item={item} busy={busy} activeTab={activeTab} onTabChange={onTabChange} />}
      </header>
    </>
  )
}