"use client"

import type { SettingsCardSave } from "./settings-card-fields"

import { BusinessHoursSection } from "./BusinessHoursSection"

interface BusinessHoursCardProps {
  onSave?: SettingsCardSave
}

export function BusinessHoursCard({ onSave }: BusinessHoursCardProps) {
  return (
    <BusinessHoursSection onSave={onSave} />
  )
} 