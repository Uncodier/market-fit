"use client"

import type { Dispatch, SetStateAction } from "react"
import { CatalogItem } from "@/app/types"
import { isAccessOnlyItem } from "@/app/catalog/product-details"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { Switch } from "@/app/components/ui/switch"
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group"
import {
  SectionCard,
  SectionCardHeader,
  SectionCardTitle,
  SectionCardDescription,
  SectionCardContent,
} from "@/app/components/ui/section-card"
import { ActionFooter } from "@/app/components/ui/card-footer"
import { ReservationScheduleCard } from "./ReservationScheduleCard"
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { toast } from "sonner"
import type { SaveDetail } from "./CatalogItemProperties"

interface ChannelsTabProps {
  item: CatalogItem | null
  formData: Partial<CatalogItem>
  setFormData: Dispatch<SetStateAction<Partial<CatalogItem>>>
  handleSave: () => void
  saving: boolean
  saveDetail: SaveDetail
}

export function ChannelsTab({
  item,
  formData,
  setFormData,
  handleSave,
  saving,
  saveDetail,
}: ChannelsTabProps) {
  const { t } = useLocalization()
  const screens = useOptionalScreenAccess()
  // Passes/plans are access-only: purchase grants access; booking happens later against this calendar.
  // Drop-in services require picking a slot at checkout.
  const isAccessOnly = isAccessOnlyItem(formData as CatalogItem)
  const isPass = formData.kind === "digital_asset" && formData.digital_subtype === "pass"
  const reservationMode = formData.metadata?.reservation_mode || "parent"
  const changeChannel = async (field: "is_shop_listed" | "is_marketplace_listed" | "is_pos_available", checked: boolean) => {
    if (!item) {
      setFormData(draft => ({ ...draft, [field]: checked }))
      return
    }
    try {
      await saveDetail({ [field]: checked })
    } catch {
      toast.error("Could not update the sales channel. Try again.")
    }
  }
  const changed = !item || item.is_recurring !== formData.is_recurring ||
    item.is_reservation !== formData.is_reservation || item.pass_uses !== formData.pass_uses ||
    item.pass_validity_days !== formData.pass_validity_days || item.metadata?.contract_required !== formData.metadata?.contract_required ||
    item.metadata?.reservation_mode !== formData.metadata?.reservation_mode

  return (
    <div className="min-w-0 space-y-4">
      <section aria-label={t("catalog.channels.title") || "Channels & Behavior"}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("catalog.tabs.channels") || "Channels"}</h2>
          {changed && <Button variant="outline" onClick={handleSave} disabled={saving} size="sm" className="h-8">
            {t("catalog.channels.saveBehaviors") || "Save Behaviors"}
          </Button>}
        </div>
        <div className="divide-y divide-border/50 [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-4 [&>div]:py-2 [&_label]:text-sm [&_p]:text-xs">
          {([
            ["is_shop_listed", "Shop", "List this item in your own shop."],
            ["is_marketplace_listed", t("catalog.create.marketplace") || "Marketplace", "List this item in the public marketplace."],
          ] as const).map(([field, label, help]) => {
            const inherited = !!item?.parent_id && item.parent?.site_id === item.site_id && !!item.parent?.[field]
            return <div key={field}>
              <div>
                <Label htmlFor={field} className="cursor-pointer">{label}</Label>
                <p id={`${field}-help`} className="text-muted-foreground">
                  {inherited ? "Published through the parent item. Manage visibility on the parent."
                    : item?.status === "archived" ? "Archived items stay hidden until restored."
                    : item?.availability_mode === "manual" && item.availability_status !== "available"
                      ? "Set manual status to Available to show this item publicly." : help}
                </p>
              </div>
              <Switch id={field} aria-describedby={`${field}-help`} disabled={saving || inherited}
                checked={inherited || !!formData[field]} onCheckedChange={checked => void changeChannel(field, checked)} />
            </div>
          })}
          <div>
            <div>
              <Label htmlFor="is_pos_available" className="text-base cursor-pointer">
                {t("catalog.channels.availableInPos") || "Available in POS"}
              </Label>
              <p className="text-sm text-muted-foreground">
                {t("catalog.channels.availableInPosHelp") || "Show in Point of Sale screens"}
              </p>
            </div>
            <Switch
              id="is_pos_available"
              disabled={saving}
              checked={formData.is_pos_available ?? true}
              onCheckedChange={checked => void changeChannel("is_pos_available", checked)}
            />
          </div>

          <div>
            <div>
              <Label htmlFor="is_recurring" className="text-base cursor-pointer">
                {t("catalog.channels.recurring") || "Recurring Subscription"}
              </Label>
              <p className="text-sm text-muted-foreground">
                {t("catalog.channels.recurringHelp") || "Billed on a schedule instead of one-time"}
              </p>
            </div>
            <Switch
              id="is_recurring"
              checked={formData.is_recurring || false}
              onCheckedChange={(checked) => setFormData({...formData, is_recurring: checked as boolean})}
            />
          </div>

          <div>
            <div>
              <Label htmlFor="is_reservation" className="text-base cursor-pointer">
                {isAccessOnly
                  ? (t("catalog.channels.masterCalendar") || "Master Calendar")
                  : (t("catalog.channels.requiresReservation") || "Requires Reservation")}
              </Label>
              <p className="text-sm text-muted-foreground">
                {isAccessOnly
                  ? (t("catalog.channels.masterCalendarHelp") || "Owns the schedule members book after purchase — checkout does not require a slot")
                  : (t("catalog.channels.requiresReservationHelp") || "Customer must book a time slot at purchase")}
              </p>
            </div>
            <Switch
              id="is_reservation"
              checked={formData.is_reservation || false}
              onCheckedChange={(checked) => setFormData({...formData, is_reservation: checked as boolean})}
            />
          </div>

          {item && screens?.verifiedWorkspaceLists?.isAdmin && screens.verifiedWorkspaceLists.siteId === item.site_id &&
            screens.canAccessNavKey('salesContracts') && <div>
            <div><Label htmlFor="contract_required">Require signed sales agreement at checkout</Label>
              <p className="text-muted-foreground">Collect signatures on the matching customer quotation. Guest checkout is unavailable.</p></div>
            <Switch id="contract_required" checked={!!formData.metadata?.contract_required} onCheckedChange={checked =>
              setFormData(current => ({ ...current, metadata: { ...current.metadata, contract_required: checked } }))}/>
          </div>}
          {isPass && (
            <div className="flex-wrap [&>div]:min-w-0 [&>div]:flex-auto">
              <div className="space-y-2">
                <Label>{t("catalog.channels.totalUses") || "Total Uses (Empty = Unlimited)"}</Label>
                <Input
                  type="number"
                  value={formData.pass_uses || ''}
                  onChange={e => setFormData({...formData, pass_uses: e.target.value ? parseInt(e.target.value) : null})}
                  placeholder={t("catalog.channels.totalUsesPlaceholder") || "e.g. 10 sessions"}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("catalog.channels.validityDays") || "Validity Days (Empty = Never expires)"}</Label>
                <Input
                  type="number"
                  value={formData.pass_validity_days || ''}
                  onChange={e => setFormData({...formData, pass_validity_days: e.target.value ? parseInt(e.target.value) : null})}
                  placeholder={t("catalog.channels.validityDaysPlaceholder") || "e.g. 30 days"}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {formData.is_reservation && item && (
        <div className="space-y-4">
          {isAccessOnly && (
            <div className="p-4 bg-muted/30 rounded-xl border text-sm text-muted-foreground flex gap-3">
              <div className="mt-0.5">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
              </div>
              <div>
                <span className="font-medium text-foreground block mb-1">
                  {isPass
                    ? (t("catalog.channels.passAsCalendar") || "Pass as calendar")
                    : (t("catalog.channels.planAsCalendar") || "Plan as calendar")}
                </span>
                {t("catalog.channels.masterCalendarInfo") ||
                  "This item is the master calendar — purchase grants access only; members book slots afterward. Add a separate reservable service only if you also want drop-in sales against the same capacity."}
              </div>
            </div>
          )}

          {item.parent_id && (
            <SectionCard>
              <SectionCardHeader>
                <SectionCardTitle>{t("catalog.channels.reservationModeTitle") || "Reservation Behavior"}</SectionCardTitle>
                <SectionCardDescription>
                  {t("catalog.channels.reservationModeDesc") || "Choose how this variant handles its schedule and capacity."}
                </SectionCardDescription>
              </SectionCardHeader>
              <SectionCardContent>
                <RadioGroup 
                  value={reservationMode}
                  onValueChange={(val: "parent" | "override" | "independent") => setFormData({
                    ...formData,
                    metadata: {
                      ...formData.metadata,
                      reservation_mode: val
                    }
                  })}
                  className="space-y-3"
                >
                  <div className="flex items-start space-x-3 space-y-0">
                    <RadioGroupItem value="parent" id="mode-parent" className="mt-1" />
                    <div className="space-y-1 leading-none">
                      <Label htmlFor="mode-parent" className="font-medium">{t("catalog.channels.modeParent") || "Use parent configuration"}</Label>
                      <p className="text-sm text-muted-foreground">
                        {t("catalog.channels.modeParentDesc") || "Shares both schedule hours and capacity with the parent service."}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start space-x-3 space-y-0">
                    <RadioGroupItem value="override" id="mode-override" className="mt-1" />
                    <div className="space-y-1 leading-none">
                      <Label htmlFor="mode-override" className="font-medium">{t("catalog.channels.modeOverride") || "Override schedule"}</Label>
                      <p className="text-sm text-muted-foreground">
                        {t("catalog.channels.modeOverrideDesc") || "Set custom hours for this variant, but continue sharing the capacity limit with the parent service."}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start space-x-3 space-y-0">
                    <RadioGroupItem value="independent" id="mode-independent" className="mt-1" />
                    <div className="space-y-1 leading-none">
                      <Label htmlFor="mode-independent" className="font-medium">{t("catalog.channels.modeIndependent") || "Independent schedule and capacity"}</Label>
                      <p className="text-sm text-muted-foreground">
                        {t("catalog.channels.modeIndependentDesc") || "Set custom hours and track capacity separately from the parent service."}
                      </p>
                    </div>
                  </div>
                </RadioGroup>
              </SectionCardContent>
              <ActionFooter>
                <Button variant="outline" onClick={handleSave} disabled={saving} size="sm">
                  {t("catalog.channels.saveBehaviors") || "Save Behaviors"}
                </Button>
              </ActionFooter>
            </SectionCard>
          )}

          {(!item.parent_id || reservationMode !== 'parent') && (
            <ReservationScheduleCard catalogItemId={item.id} />
          )}
        </div>
      )}
    </div>
  )
}
