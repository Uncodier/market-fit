"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Button } from "@/app/components/ui/button"
import { Label } from "@/app/components/ui/label"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from "@/app/components/ui/section-card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { getCommerceSettings, updateCommerceSettings } from "./commerce-actions"
import { policyOptions, type CommercePolicies } from "./commerce-policies"
import { SettingsFormSkeleton } from "./settings-form-skeleton"

export function CommerceSettings({ siteId, actorId }: { siteId: string; actorId?: string }) {
  const { t } = useLocalization()
  const { data, error, mutate } = useSWR(["commerce-settings", siteId, actorId], () => getCommerceSettings(siteId),
    { keepPreviousData: false, shouldRetryOnError: false })
  const [draft, setDraft] = useState<CommercePolicies | null>(null)
  const [saving, setSaving] = useState(false)

  if (error && !data) return <div role="alert" className="space-y-4">
    <p>{t("settings.commerce.loadError")}</p>
    <Button variant="outline" onClick={() => void mutate()}>{t("common.retry")}</Button>
  </div>
  if (!data) return <SettingsFormSkeleton segment="commerce" />
  const policies = draft ?? data.policies
  const fields = Object.keys(policyOptions) as (keyof CommercePolicies)[]

  async function save() {
    if (!draft || saving || !data?.canEdit) return
    setSaving(true)
    try {
      await mutate(updateCommerceSettings(siteId, draft), { revalidate: false })
      setDraft(null)
      toast.success(t("common.saved"))
    } catch {
      toast.error(t("settings.commerce.saveError"))
    } finally {
      setSaving(false)
    }
  }

  return <SectionCard id="commerce">
    <SectionCardHeader title={t("settings.tabs.commerce")} description={t("settings.commerce.description")} />
    <SectionCardContent>
      {fields.map(field => <div key={field} className="space-y-2">
        <Label htmlFor={field}>{t(`settings.commerce.${field}`)}</Label>
        <Select value={policies[field]} disabled={saving || !data.canEdit}
          onValueChange={value => setDraft({ ...policies, [field]: value })}>
          <SelectTrigger id={field}><SelectValue /></SelectTrigger>
          <SelectContent>{policyOptions[field].map(value => (
            <SelectItem key={value} value={value}>{t(`settings.commerce.${value}`)}</SelectItem>
          ))}</SelectContent>
        </Select>
        {field !== "default_availability_mode" && <p className="text-sm text-muted-foreground">{t(`settings.commerce.${field}.hint`)}</p>}
      </div>)}
    </SectionCardContent>
    {data.canEdit && <SectionCardFooter onSave={save} saving={saving} dirty={fields.some(field => policies[field] !== data.policies[field])}
      saveLabel={t("common.save")} savingLabel={t("common.saving")} />}
  </SectionCard>
}