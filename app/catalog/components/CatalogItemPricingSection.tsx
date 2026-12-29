"use client"

import type { Dispatch, SetStateAction } from "react"
import { CatalogItem } from "@/app/types"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import {
  SectionCard,
  SectionCardHeader,
  SectionCardTitle,
  SectionCardDescription,
  SectionCardContent,
} from "@/app/components/ui/section-card"
import { ActionFooter } from "@/app/components/ui/card-footer"
import { COMMON_CURRENCIES } from "@/app/lib/currencies"
import { DollarSign, Wallet } from "@/app/components/ui/icons"
import { PropertyRow } from "@/app/leads/components/PropertyRow"
import { formatCurrency } from "@/app/lib/formatters"
import type { SaveDetail } from "./CatalogItemProperties"
import { DynamicPricingCard } from "./DynamicPricingCard"
import type { GroupControls } from "./CatalogDetailGroup"
import { useLocalization } from "@/app/context/LocalizationContext"

interface CatalogItemPricingSectionProps {
  item: CatalogItem | null
  formData: Partial<CatalogItem>
  setFormData: Dispatch<SetStateAction<Partial<CatalogItem>>>
  handleSave: () => void
  saving: boolean
  saveDetail: SaveDetail
  controls?: GroupControls
}

export function CatalogItemPricingSection({
  item,
  formData,
  setFormData,
  handleSave,
  saving,
  saveDetail,
  controls,
}: CatalogItemPricingSectionProps) {
  const { t } = useLocalization()
  const isDynamic = Boolean(formData.is_dynamic_price)

  return (
    <>
      {item ? (
        <section aria-label={t("catalog.pricing.title") || "Pricing"} className="grid min-w-0">
          <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("catalog.pricing.title") || "Pricing"}</h2>
          {(["target_sale_price", "cost"] as const).map(key => {
            if (key === "target_sale_price" && isDynamic) return null
            const label = key === "cost" ? t("catalog.pricing.cost") || "Cost" : t("catalog.pricing.salePrice") || "Sale Price"
            const amount = item[key]
            return <PropertyRow key={key} icon={<DollarSign />} label={label} readOnly={saving} editorLayout="stacked"
              value={amount == null ? "" : formatCurrency(amount, item.currency || "USD")} empty={amount == null} showEmpty
              editValue={amount?.toString() ?? ""}
              validate={value => value && (!Number.isFinite(Number(value)) || Number(value) < 0) ? "Enter a valid amount" : null}
              onCommit={value => saveDetail({ [key]: value === "" ? null : Number(value) })}
              renderEditor={(draft, change) => <Input autoFocus type="number" min="0" step="0.0001" aria-label={label}
                value={draft} onChange={e => change(e.target.value)} className="h-8 text-sm" />} />
          })}
          <PropertyRow icon={<Wallet />} label={t("catalog.pricing.currency") || "Currency"} value={item.currency || "USD"}
            readOnly={saving} editValue={item.currency || "USD"} editorLayout="stacked" saveOnEnter={false} onCommit={currency => saveDetail({ currency })}
            renderEditor={(value, change) => (
              <Select value={value} onValueChange={change}>
                <SelectTrigger aria-label="Currency" className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{COMMON_CURRENCIES.map(c => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
            )} />
        </section>
      ) : <SectionCard>
        <SectionCardHeader>
          <SectionCardTitle>{t('catalog.pricing.title') || 'Pricing'}</SectionCardTitle>
          <SectionCardDescription>
            {isDynamic
              ? (t('catalog.pricing.descDynamic') || "Sale price is determined by dynamic quote configuration below")
              : (t('catalog.pricing.descFixed') || "Default pricing (can be overridden by Price Lists)")}
          </SectionCardDescription>
        </SectionCardHeader>
        <SectionCardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            {!isDynamic && (
              <div className="space-y-2">
                <Label htmlFor="sale-price">{t('catalog.pricing.salePrice') || 'Sale Price'}</Label>
                <Input
                  id="sale-price"
                  type="number"
                  step="0.01"
                  value={formData.target_sale_price ?? ''}
                  onChange={e => setFormData({...formData, target_sale_price: e.target.value === '' ? undefined : e.target.valueAsNumber})}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>{t('catalog.pricing.cost') || 'Cost'}</Label>
              <Input
                type="number"
                step="0.01"
                value={formData.cost || ''}
                onChange={e => setFormData({...formData, cost: parseFloat(e.target.value) || undefined})}
              />
            </div>
            <div className="space-y-2 col-span-2">
              <Label>{t('catalog.pricing.currency') || 'Currency'}</Label>
              <Select
                value={formData.currency || 'USD'}
                onValueChange={(val) => setFormData({...formData, currency: val})}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {COMMON_CURRENCIES.map(c => (
                    <SelectItem key={c.code} value={c.code}>{c.code} - {c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </SectionCardContent>
        <ActionFooter>
          <Button variant="outline" onClick={handleSave} disabled={saving} size="sm">{saving ? (t('common.saving') || "Saving...") : (t('common.savePricing') || "Save Pricing")}</Button>
        </ActionFooter>
      </SectionCard>}

      <DynamicPricingCard
        item={item}
        formData={formData}
        onChange={setFormData}
        controls={controls}
      />
    </>
  )
}
