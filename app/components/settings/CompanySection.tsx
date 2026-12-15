"use client"

import type { SettingsCardSave } from "./settings-card-fields"

import { CompanyProfileCard } from "./CompanyProfileCard"
import { BusinessHoursCard } from "./BusinessHoursCard"
import { LocationsCard } from "./LocationsCard"


interface CompanySectionProps {
  active: boolean
  onSave?: SettingsCardSave
}

export function CompanySection({ active, onSave }: CompanySectionProps) {
  if (!active) return null

  return (
    <div className="space-y-4">
      <CompanyProfileCard onSave={onSave} />
      <LocationsCard onSave={onSave} />
      <BusinessHoursCard onSave={onSave} />
    </div>
  )
} 