"use client"

import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { CatalogItem } from "@/app/types"
import { getAttributeFieldsForItem, type AttributeField } from "../product-details"
import { CatalogDetailGroup, type GroupControls } from "./CatalogDetailGroup"

export function CatalogItemAttributes({ item, formData, setFormData, controls }: {
  item: CatalogItem
  formData: Partial<CatalogItem>
  setFormData: (value: Partial<CatalogItem>) => void
  controls?: GroupControls
}) {
  const { t } = useLocalization()
  const fields = getAttributeFieldsForItem(item.kind === "digital_asset" && !item.digital_subtype
    ? { ...item, digital_subtype: "file" } : item)
  if (!fields.length) return null

  const attributes = formData.metadata?.attributes || {}
  const edit = (field: AttributeField, value: string) => {
    const next = { ...attributes }
    if (value) next[field] = value
    else delete next[field]
    setFormData({ metadata: { attributes: next } })
  }
  return (
    <CatalogDetailGroup title={t("marketplace.catalogDetails.attributes") || "Product Attributes"} controls={controls}>
      <div className="space-y-2">
        {fields.map(field => {
          const label = field.charAt(0).toUpperCase() + field.slice(1).replaceAll("_", " ")
          const id = `item-attribute-${field}`
          return (
            <div key={field} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-2">
              <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
              <Input id={id} name={field} value={attributes[field] ?? ""} className="h-8 min-w-0 px-2 text-sm"
                onChange={event => edit(field, event.target.value)}
                onKeyDown={event => {
                  if (!controls?.dirty || controls.saving || event.nativeEvent.isComposing) return
                  if (event.key === "Enter") controls.onSave()
                  if (event.key === "Escape") controls.onCancel()
                }} />
            </div>
          )
        })}
      </div>
    </CatalogDetailGroup>
  )
}