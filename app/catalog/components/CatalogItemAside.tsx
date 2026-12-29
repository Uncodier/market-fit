"use client"

import { useState, type Dispatch, type SetStateAction } from "react"
import { Button } from "@/app/components/ui/button"
import { ChevronDown } from "@/app/components/ui/icons"
import { ImageUpload } from "@/app/components/ui/image-upload"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { RelationSelect, type RelationSelectValue } from "@/app/components/ui/relation-select"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { Textarea } from "@/app/components/ui/textarea"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { CatalogCategory, CatalogItem } from "@/app/types"
import { catalogPriceLabel } from "../item-labels"

interface AsideProps {
  formData: Partial<CatalogItem>
  setFormData: Dispatch<SetStateAction<Partial<CatalogItem>>>
  categories: CatalogCategory[]
  category: RelationSelectValue
  onCategoryChange: (value: RelationSelectValue) => void
}

export function CatalogItemAside({ formData, setFormData, categories, category, onCategoryChange }: AsideProps) {
  const { t } = useLocalization()
  const [expanded, setExpanded] = useState(!formData.id)
  const patch = (fields: Partial<CatalogItem>) => setFormData(current => ({ ...current, ...fields }))
  const title = t("catalog.form.basicDetails") || "Basic Details"

  return (
    <aside aria-label={title} className="w-full min-w-0 shrink-0 border-b border-border/50 py-5 lg:w-[340px] lg:border-b-0 lg:border-l lg:pl-8 xl:w-[380px]">
      <div className="lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:max-h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {formData.is_dynamic_price ? t("catalog.dynamicPricing.title") || "Dynamic pricing" : t("catalog.pricing.salePrice") || "Sale Price"}
            </p>
            <p className="mt-1 break-words text-xl font-semibold tabular-nums">{catalogPriceLabel(formData, t)}</p>
          </div>
          <Button type="button" variant="outline" size="sm" className="gap-1.5 lg:hidden"
            aria-expanded={expanded} aria-controls="catalog-item-fields" onClick={() => setExpanded(!expanded)}>
            {title} <ChevronDown size={14} className={expanded ? "rotate-180" : ""} />
          </Button>
        </div>
        <Tabs id="catalog-item-fields" defaultValue="info" className={`mt-4 min-w-0 pb-1 ${expanded ? "" : "hidden lg:block"}`}>
          <TabsList aria-label={title} className="mb-3 h-8 w-full justify-start overflow-x-auto rounded-full bg-muted/30 p-0.5">
            <TabsTrigger value="info" className="h-7 rounded-full px-3 text-xs">{title}</TabsTrigger>
            <TabsTrigger value="image" className="h-7 rounded-full px-3 text-xs">{t("catalog.form.image") || "Image"}</TabsTrigger>
          </TabsList>
          <TabsContent value="info" className="mt-0 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="name">{t("catalog.form.name") || "Name"}</Label>
              <Input id="name" name="name" value={formData.name || ""} onChange={e => patch({ name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sku">{t("catalog.form.sku") || "SKU"}</Label>
              <Input id="sku" name="sku" value={formData.sku || ""} className="font-mono"
                placeholder="Optional unique identifier" onChange={e => patch({ sku: e.target.value })} />
            </div>
            <RelationSelect label={t("catalog.form.category") || "Category"} value={category} onValueChange={onCategoryChange}
              options={categories.map(c => ({ id: c.id, label: c.name }))} placeholder="Select or create category..." />
            <div className="space-y-1.5">
              <Label htmlFor="item-kind">{t("catalog.form.type") || "Type"}</Label>
              <Select value={formData.kind || "product"} onValueChange={(kind: CatalogItem["kind"]) => patch({
                kind, digital_subtype: kind === "digital_asset" ? formData.digital_subtype : null,
              })}>
                <SelectTrigger id="item-kind"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="product">{t("catalog.create.product") || "Physical Product"}</SelectItem>
                  <SelectItem value="service">{t("catalog.create.service") || "Service"}</SelectItem>
                  <SelectItem value="digital_asset">{t("catalog.create.digitalAsset") || "Digital Asset"}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {formData.kind === "digital_asset" && (
              <div className="space-y-1.5">
                <Label htmlFor="item-subtype">{t("catalog.form.subtype") || "Subtype"}</Label>
                <Select value={formData.digital_subtype || "file"}
                  onValueChange={(digital_subtype: NonNullable<CatalogItem["digital_subtype"]>) => patch({ digital_subtype })}>
                  <SelectTrigger id="item-subtype"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="file">Digital File</SelectItem>
                    <SelectItem value="ticket">Ticket / Event</SelectItem>
                    <SelectItem value="course">{t("catalog.create.course") || "Course"}</SelectItem>
                    <SelectItem value="pass">Redeemable Pass</SelectItem>
                    <SelectItem value="license">{t("catalog.create.license") || "License"}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="item-description">{t("catalog.form.description") || "Description"}</Label>
              <Textarea id="item-description" value={formData.description || ""} rows={4}
                onChange={e => patch({ description: e.target.value })} />
            </div>
          </TabsContent>
          <TabsContent value="image" className="mt-0">
            <ImageUpload value={formData.image_url || ""} onChange={image_url => patch({ image_url })}
              onRemove={() => patch({ image_url: undefined })} />
          </TabsContent>
        </Tabs>
      </div>
    </aside>
  )
}