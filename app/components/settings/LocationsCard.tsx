"use client"

import type { SettingsCardSave } from "./settings-card-fields"

import { OfficeLocationsSection } from "./OfficeLocationsSection"
import { ServiceAvailableRestrictionsSection } from "./ServiceAvailableRestrictionsSection"
import { ServiceExclusionsAddressesSection } from "./ServiceExclusionsAddressesSection"

interface LocationsCardProps {
  onSave?: SettingsCardSave
}

export function LocationsCard({ onSave }: LocationsCardProps) {
  return (
    <div className="space-y-4">
      <OfficeLocationsSection onSave={onSave} />
      <ServiceAvailableRestrictionsSection onSave={onSave} />
      <ServiceExclusionsAddressesSection onSave={onSave} />
    </div>
  )
} 