"use client"

import { useState } from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import { Form, FormField, FormItem, FormControl, FormMessage } from "@/app/components/ui/form"
import { SectionCard, SectionCardHeader, SectionCardContent, SectionCardFooter } from "@/app/components/ui/section-card"
import { Textarea } from "@/app/components/ui/textarea"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import type { SiteSettings } from "@/app/context/site-types"
import { useLocalization } from "@/app/context/LocalizationContext"
import { isStrategyTab, strategyCards, strategyCardTitleKey } from "./context-navigation"

type StrategyPatch = { goals: NonNullable<SiteSettings["goals"]> } | { swot: NonNullable<SiteSettings["swot"]> }
type StrategyValues = Pick<SiteFormValues, "goals" | "swot">

export function StrategySection({ tab, initialData, onSave }: {
  tab: string
  initialData?: Partial<StrategyValues>
  onSave: (patch: StrategyPatch) => Promise<void>
}) {
  const { t } = useLocalization()
  const form = useForm<StrategyValues>({ defaultValues: { goals: initialData?.goals, swot: initialData?.swot } })
  const [savingCard, setSavingCard] = useState<string | null>(null)

  if (!isStrategyTab(tab)) return null
  const cards = strategyCards[tab]

  const save = async (cardId: string) => {
    if (savingCard) return
    setSavingCard(cardId)
    const fields = cards.map(({ field }) => [field, form.getValues(field) ?? ""] as const)
    try {
      if (tab === "goals") {
        const { quarterly = "", yearly = "", fiveYear = "", tenYear = "" } = form.getValues("goals") ?? {}
        await onSave({ goals: { quarterly, yearly, fiveYear, tenYear } })
      } else {
        const { strengths = "", weaknesses = "", opportunities = "", threats = "" } = form.getValues("swot") ?? {}
        await onSave({ swot: { strengths, weaknesses, opportunities, threats } })
      }
      // A save in this tab must not clear dirty fields in other tabs.
      for (const [field, defaultValue] of fields) form.resetField(field, { defaultValue })
      toast.success(t("common.saved") || "Saved successfully")
    } catch {
      toast.error(t("system.error.save") || "Could not save changes")
    } finally {
      setSavingCard(null)
    }
  }

  return (
    <Form {...form}>
      <div className="space-y-4">
        {cards.map(({ id, field, title }) => {
          const label = t(strategyCardTitleKey(field)) || title
          return (
            <FormField key={id} control={form.control} name={field} render={({ field: input, fieldState }) => (
              <SectionCard id={id}>
                <SectionCardHeader title={label} description={t(`settings.company.${field}.description`)} />
                <SectionCardContent>
                  <FormItem>
                    <FormControl>
                      <Textarea
                        {...input}
                        aria-label={label}
                        placeholder={t(`settings.company.${field}.placeholder`)}
                        className="min-h-[72px]"
                        value={input.value ?? ""}
                        disabled={savingCard !== null}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                </SectionCardContent>
                <SectionCardFooter
                  saving={savingCard === id}
                  saveDisabled={savingCard !== null || !fieldState.isDirty}
                  onSave={() => save(id)}
                  saveLabel={t("settings.company.common.save") || "Save"}
                  savingLabel={t("settings.company.common.saving") || "Saving..."}
                />
              </SectionCard>
            )} />
          )
        })}
      </div>
    </Form>
  )
}