"use client"

import { useState, type ReactNode } from "react"
import { PropertyRow, ShowEmptyFieldsToggle } from "@/app/leads/components/PropertyRow"
import { FileText, Folder, Hash, Package, Tag, X } from "@/app/components/ui/icons"
import { ImageUpload } from "@/app/components/ui/image-upload"
import { Input } from "@/app/components/ui/input"
import { RelationSelect, type RelationSelectValue } from "@/app/components/ui/relation-select"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { Textarea } from "@/app/components/ui/textarea"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { CatalogItem, CatalogCategory } from "@/app/types"
import type { CatalogDetailPatch } from "../detail-actions"
import { catalogPriceLabel } from "../item-labels"
import { toast } from "sonner"

export type SaveDetail = (patch: CatalogDetailPatch) => Promise<void>

interface Props {
  item: CatalogItem
  categories: CatalogCategory[]
  category: RelationSelectValue
  saveCategory: (value: RelationSelectValue) => Promise<void>
  save: SaveDetail
  busy: boolean
  availability: ReactNode
  attributes: ReactNode
  pricing: ReactNode
  marketing: ReactNode
}

export function CatalogItemProperties({ item, category, categories, save, saveCategory, busy, availability, attributes, pricing, marketing }: Props) {
  const { t } = useLocalization()
  const [expanded, setExpanded] = useState(false)
  const [panel, setPanel] = useState("info")
  const [showEmpty, setShowEmpty] = useState(false)
  const hiddenCount = [item.sku, category, item.description].filter(value => !value).length
  const kinds = {
    product: t("catalog.create.product") || "Physical Product",
    service: t("catalog.create.service") || "Service",
    digital_asset: t("catalog.create.digitalAsset") || "Digital Asset",
  }
  const subtypes = {
    file: t("catalog.create.file") || "File", ticket: t("catalog.create.ticket") || "Ticket",
    course: t("catalog.create.course") || "Course", pass: t("catalog.create.pass") || "Pass",
    license: t("catalog.create.license") || "License",
  }
  const updateImage = async (image_url: string | null) => {
    try { await save({ image_url }) } catch { toast.error("Could not save image") }
  }

  return (
    <aside aria-label="About this item" className="w-full min-w-0 shrink-0 border-b border-border/50 py-5 lg:w-[340px] lg:border-b-0 lg:border-l lg:pl-8 xl:w-[380px]">
      <div className="lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:flex lg:max-h-[calc(100dvh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:flex-col">
        <Tabs id="item-properties" value={panel} onValueChange={value => { setPanel(value); setExpanded(true) }}
          className="flex min-h-0 w-full min-w-0 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 lg:gap-3">
            <p className="hidden text-xs font-medium uppercase tracking-wider text-muted-foreground lg:block">About</p>
            <TabsList aria-label="Item information" className="h-8 min-w-0 justify-start overflow-x-auto rounded-full bg-muted/30 p-0.5 lg:order-last lg:w-full">
              <TabsTrigger value="info" onClick={() => setExpanded(true)} className="h-7 rounded-full px-3 text-xs">Info</TabsTrigger>
              <TabsTrigger value="pricing" onClick={() => setExpanded(true)} className="h-7 rounded-full px-3 text-xs">{t("catalog.pricing.title") || "Pricing"}</TabsTrigger>
              <TabsTrigger value="media" onClick={() => setExpanded(true)} className="h-7 rounded-full px-3 text-xs">Media</TabsTrigger>
            </TabsList>
            <button type="button" className="truncate text-sm font-semibold tabular-nums hover:underline" title="Edit pricing"
              onClick={() => { setPanel("pricing"); setExpanded(true) }}>{catalogPriceLabel(item, t)}</button>
            {expanded && <button type="button" className="shrink-0 p-2 lg:hidden" aria-label="Collapse item information" onClick={() => setExpanded(false)}><X size={15} /></button>}
          </div>
          <div key={panel} className={`mt-3 min-h-0 max-h-[45dvh] overflow-y-auto lg:max-h-none lg:pr-1 ${expanded ? "" : "hidden lg:block"}`}>
          <TabsContent value="info" className="mt-0 min-w-0 space-y-5 pb-2">
            <div className="grid min-w-0">
            <PropertyRow icon={<Package />} label={t("catalog.form.name") || "Name"} value={item.name}
              readOnly={busy} editValue={item.name} validate={value => value.trim() ? null : "Name is required"}
              onCommit={value => save({ name: value.trim() })}
              renderEditor={(value, change) => <Input autoFocus aria-label="Name" className="h-8 text-sm" maxLength={500}
                value={value} onChange={e => change(e.target.value)} />} />
            <PropertyRow icon={<Hash />} label={t("catalog.form.sku") || "SKU"} value={item.sku} copyValue={item.sku}
              readOnly={busy} empty={!item.sku} showEmpty={showEmpty} editValue={item.sku || ""}
              onCommit={value => save({ sku: value.trim() || null })}
              renderEditor={(value, change) => <Input autoFocus aria-label="SKU" maxLength={200} className="h-8 text-sm"
                value={value} onChange={e => change(e.target.value)} />} />
            <PropertyRow<RelationSelectValue> icon={<Folder />} label={t("catalog.form.category") || "Category"}
              value={category?.label} empty={!category} showEmpty={showEmpty} editValue={category}
              editorLayout="stacked" saveOnEnter={false} readOnly={busy} onCommit={saveCategory}
              renderEditor={(value, change) => <RelationSelect label="Category" hideLabel value={value} onValueChange={change}
                options={categories.map(c => ({ id: c.id, label: c.name }))} clearable placeholder="Select or create..." />} />
            <PropertyRow<CatalogItem["kind"]> icon={<Tag />} label={t("catalog.form.type") || "Type"}
              value={kinds[item.kind]} editValue={item.kind} saveOnEnter={false} editorLayout="stacked" readOnly={busy}
              onCommit={kind => save({ kind, digital_subtype: kind === "digital_asset" ? item.digital_subtype || "file" : null })}
              renderEditor={(value, change) => (
                <Select value={value} onValueChange={change}>
                  <SelectTrigger aria-label="Type" className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(kinds).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
                </Select>
              )} />
            {item.kind === "digital_asset" && (
              <PropertyRow<keyof typeof subtypes> icon={<FileText />} label={t("catalog.form.subtype") || "Subtype"}
                value={subtypes[item.digital_subtype || "file"]} editValue={item.digital_subtype || "file"}
                saveOnEnter={false} editorLayout="stacked" readOnly={busy} onCommit={digital_subtype => save({ digital_subtype })}
                renderEditor={(value, change) => (
                  <Select value={value} onValueChange={change}>
                    <SelectTrigger aria-label="Subtype" className="h-8 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(subtypes).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
                  </Select>
                )} />
            )}
            <PropertyRow icon={<FileText />} label={t("catalog.form.description") || "Description"} value={item.description}
              empty={!item.description} showEmpty={showEmpty} multiline editorLayout="stacked" readOnly={busy}
              editValue={item.description || ""} saveOnEnter={false} onCommit={value => save({ description: value || null })}
              renderEditor={(value, change) => <Textarea autoFocus aria-label="Description" rows={4} maxLength={10000}
                className="text-sm" value={value} onChange={e => change(e.target.value)} />} />
            <ShowEmptyFieldsToggle showEmpty={showEmpty} hiddenCount={hiddenCount} onToggle={() => setShowEmpty(!showEmpty)} />
            </div>
            {availability}
            {attributes}
          </TabsContent>
          <TabsContent value="pricing" className="mt-0 min-w-0 space-y-5 pb-2">
            {pricing}
          </TabsContent>
          <TabsContent value="media" className="mt-0 min-w-0 space-y-5 pb-2">
            <ImageUpload disabled={busy} value={item.image_url || ""} onChange={updateImage} onRemove={() => void updateImage(null)} />
            {marketing}
          </TabsContent>
          </div>
        </Tabs>
      </div>
    </aside>
  )
}