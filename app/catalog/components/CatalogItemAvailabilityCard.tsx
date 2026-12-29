"use client"

import type { Dispatch, SetStateAction } from "react"
import type { CatalogItem } from "@/app/types"
import { useLocalization } from "@/app/context/LocalizationContext"
import { SectionCard, SectionCardHeader, SectionCardTitle, SectionCardContent } from "@/app/components/ui/section-card"
import { ActionFooter } from "@/app/components/ui/card-footer"
import { Button } from "@/app/components/ui/button"
import { Label } from "@/app/components/ui/label"
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/app/components/ui/select"
import { Switch } from "@/app/components/ui/switch"
import { Boxes, CheckCircle, Sliders } from "@/app/components/ui/icons"
import { PropertyRow } from "@/app/leads/components/PropertyRow"
import { toast } from "sonner"

export type AvailabilityPatch = Partial<Pick<CatalogItem, "availability_mode" | "availability_status" | "track_inventory">>

export function CatalogItemAvailabilityCard({ formData, setFormData, handleSave, saving, saveAvailability }: {
  formData: Partial<CatalogItem>
  setFormData: Dispatch<SetStateAction<Partial<CatalogItem>>>
  handleSave: () => Promise<void>
  saving: boolean
  saveAvailability: (patch: AvailabilityPatch) => Promise<void>
}) {
  const { t } = useLocalization()
  if (formData.id) {
    const modes = {
      always: t("catalog.form.availability.always") || "Always Available",
      inventory: t("catalog.form.availability.inventory") || "Based on Inventory",
      manual: t("catalog.form.availability.manual") || "Manual Status",
    }
    const statuses = {
      available: t("catalog.status.available") || "Available",
      unavailable: t("catalog.status.unavailable") || "Unavailable",
      sold_out: t("catalog.status.soldOut") || "Sold Out",
    }
    const mode = formData.availability_mode || "always"
    const status = formData.availability_status || "available"
    return (
      <section className="grid min-w-0 border-t border-border/50 pt-5">
        <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {t("catalog.form.availabilityInventory") || "Availability & Inventory"}
        </h2>
        <PropertyRow<CatalogItem["availability_mode"]> icon={<Sliders />} label="Availability" value={modes[mode]}
          editValue={mode} readOnly={saving} editorLayout="stacked" saveOnEnter={false} onCommit={availability_mode => saveAvailability({ availability_mode })}
          renderEditor={(value, change) => (
            <Select value={value} onValueChange={change}>
              <SelectTrigger aria-label="Availability" className="h-8 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(modes).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
            </Select>
          )} />
        {mode === "manual" && (
          <PropertyRow<CatalogItem["availability_status"]> icon={<CheckCircle />} label={t("catalog.form.manualStatus") || "Manual Status"}
            value={statuses[status]} editValue={status} readOnly={saving} editorLayout="stacked" saveOnEnter={false}
            onCommit={availability_status => saveAvailability({ availability_status })}
            renderEditor={(value, change) => (
              <Select value={value} onValueChange={change}>
                <SelectTrigger aria-label="Manual status" className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(statuses).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
              </Select>
            )} />
        )}
        <PropertyRow icon={<Boxes />} label="Track inventory" value={
          <Switch checked={!!formData.track_inventory} disabled={saving} aria-label={t("catalog.form.trackInventory") || "Track inventory levels"}
            onCheckedChange={track_inventory => void saveAvailability({ track_inventory }).catch(() => toast.error("Could not update inventory tracking"))} />
        } />
      </section>
    )
  }
  return (
              <SectionCard>
                <SectionCardHeader>
                  <SectionCardTitle>{t('catalog.form.availabilityInventory') || 'Availability & Inventory'}</SectionCardTitle>
                </SectionCardHeader>
                <SectionCardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>{t('catalog.form.availabilityMode') || 'Availability Mode'}</Label>
                    <Select
                      value={formData.availability_mode || 'always'}
                      onValueChange={(val: NonNullable<CatalogItem["availability_mode"]>) => setFormData({...formData, availability_mode: val})}
                    >
                      <SelectTrigger><SelectValue/></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="always">{t('catalog.form.availability.always') || 'Always Available'}</SelectItem>
                        <SelectItem value="inventory">{t('catalog.form.availability.inventory') || 'Based on Inventory'}</SelectItem>
                        <SelectItem value="manual">{t('catalog.form.availability.manual') || 'Manual Status'}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {formData.availability_mode === 'manual' && (
                    <div className="space-y-2 pt-2 border-t">
                      <Label>{t('catalog.form.manualStatus') || 'Manual Status'}</Label>
                      <Select
                        value={formData.availability_status || 'available'}
                        onValueChange={(val: NonNullable<CatalogItem["availability_status"]>) => setFormData({...formData, availability_status: val})}
                      >
                        <SelectTrigger><SelectValue/></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="available">{t('catalog.status.available') || 'Available'}</SelectItem>
                          <SelectItem value="unavailable">{t('catalog.status.unavailable') || 'Unavailable'}</SelectItem>
                          <SelectItem value="sold_out">{t('catalog.status.soldOut') || 'Sold Out'}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="space-y-4 pt-2 border-t">
                    <div className="flex items-center justify-between">
                      <div>
                        <Label htmlFor="track_inventory" className="text-base cursor-pointer">{t('catalog.form.trackInventory') || 'Track inventory levels'}</Label>
                        <p className="text-sm text-muted-foreground">{t('catalog.form.trackInventoryHint') || 'Keep counts per location'}</p>
                      </div>
                      <Switch
                        id="track_inventory"
                        checked={formData.track_inventory || false}
                        onCheckedChange={(checked) => setFormData({...formData, track_inventory: checked as boolean})} />
                    </div>
                  </div>
                </SectionCardContent>
                <ActionFooter>
                  <Button variant="outline" onClick={handleSave} disabled={saving} size="sm">{saving ? (t('common.saving') || 'Saving...') : (t('common.saveChanges') || 'Save Changes')}</Button>
                </ActionFooter>
              </SectionCard>
  )
}
