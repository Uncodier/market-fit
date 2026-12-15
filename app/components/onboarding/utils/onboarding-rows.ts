import type { SiteOnboardingValues } from "../schemas/onboarding-schema"

export const DEFAULT_TIMEZONE = "America/Mexico_City"

export function createDefaultDays() {
  return {
    monday: { enabled: true, start: "09:00", end: "18:00" },
    tuesday: { enabled: true, start: "09:00", end: "18:00" },
    wednesday: { enabled: true, start: "09:00", end: "18:00" },
    thursday: { enabled: true, start: "09:00", end: "18:00" },
    friday: { enabled: true, start: "09:00", end: "18:00" },
    saturday: { enabled: false, start: "09:00", end: "14:00" },
    sunday: { enabled: false, start: "09:00", end: "14:00" },
  }
}

type Schedule = SiteOnboardingValues["business_hours"][number]
type Location = SiteOnboardingValues["locations"][number]
type Offer = SiteOnboardingValues["products"][number]

const defaultDays = createDefaultDays()

export function hasScheduleInput(hours: Schedule) {
  return Boolean(hours.name.trim() || hours.timezone !== DEFAULT_TIMEZONE || hours.respectHolidays === false ||
    (Object.keys(defaultDays) as (keyof typeof defaultDays)[]).some(key => {
      const day = hours.days[key]
      const initial = defaultDays[key]
      return day.enabled !== initial.enabled || day.start !== initial.start || day.end !== initial.end
    }))
}

function hasAddressInput(row: Pick<Location, "name" | "address" | "city" | "state" | "zip" | "country">) {
  return [row.name, row.address, row.city, row.state, row.zip, row.country].some(text => text?.trim())
}

export function hasLocationInput(location: Location) {
  return hasAddressInput(location) || location.restrictions?.enabled ||
    location.restrictions?.included_addresses.some(hasAddressInput) ||
    location.restrictions?.excluded_addresses.some(hasAddressInput)
}

export function hasOfferInput(offer: Offer) {
  return Boolean(offer.name.trim() || offer.description?.trim() || offer.cost || offer.lowest_sale_price || offer.target_sale_price)
}

// Drop untouched editor placeholders, not unnamed rows that still need validation.
export function pruneEmptyRows(values: SiteOnboardingValues): SiteOnboardingValues {
  return {
    ...values,
    business_hours: values.business_hours.filter(hasScheduleInput),
    locations: values.locations.filter(hasLocationInput).map(location => ({
      ...location,
      restrictions: {
        ...location.restrictions,
        included_addresses: location.restrictions.included_addresses.filter(hasAddressInput),
        excluded_addresses: location.restrictions.excluded_addresses.filter(hasAddressInput),
      },
    })),
    products: values.products.filter(hasOfferInput),
    services: values.services.filter(hasOfferInput),
  }
}
