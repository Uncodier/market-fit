"use client"

import { useState } from "react"
import { useFormContext } from "react-hook-form"
import { BrandIdentityCards } from "./BrandIdentityCards"
import { BrandStyleCards } from "./BrandStyleCards"
import { BrandVoiceCards } from "./BrandVoiceCards"
import { brandColorPaths } from "./brand-style-fields"
import type { SiteFormValues } from "./form-schema"

interface BrandingSectionProps {
  active: boolean
  onSave?: (data: SiteFormValues) => void
}

export interface BrandingCardProps {
  savingCard: string | null
  onSave: (cardId: string) => Promise<void>
}

export function BrandingSection({ active, onSave }: BrandingSectionProps) {
  const form = useFormContext<SiteFormValues>()
  const [savingCard, setSavingCard] = useState<string | null>(null)

  const handleSave = async (cardId: string) => {
    if (!onSave) return
    setSavingCard(cardId)
    try {
      if (!(await form.trigger(brandColorPaths, { shouldFocus: true }))) return
      const formData = form.getValues()
      await onSave(formData)
      form.reset(formData)
    } catch (error) {
      console.error("Error saving branding:", error)
    } finally {
      setSavingCard(null)
    }
  }

  if (!active) return null

  return (
    <div className="space-y-4">
      <BrandIdentityCards savingCard={savingCard} onSave={handleSave} />
      <BrandStyleCards savingCard={savingCard} onSave={handleSave} />
      <BrandVoiceCards savingCard={savingCard} onSave={handleSave} />
    </div>
  )
}
