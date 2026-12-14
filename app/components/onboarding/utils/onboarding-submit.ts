import { createDefaultDays, DEFAULT_TIMEZONE } from "./onboarding-rows"
import type { ZodError } from "zod"
import { ONBOARDING_STEP, steps } from "../constants/onboarding-constants"
import {
  isUsableSiteUrl,
  normalizeSiteUrl,
  siteOnboardingSchema,
  type SiteOnboardingValues,
} from "../schemas/onboarding-schema"

const DAY_KEYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const

type BusinessDays = SiteOnboardingValues["business_hours"][number]["days"]
type DayHours = BusinessDays[keyof BusinessDays]

const DEFAULT_DAYS = createDefaultDays()

function hasName<T extends { name?: string }>(item: T): boolean {
  return Boolean(item.name && item.name.trim())
}

export function finiteNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function nonNegativeNumber(value: unknown, fallback = 0): number {
  return Math.max(0, finiteNumber(value, fallback))
}

function sanitizeDay(day: DayHours | undefined, fallback: DayHours) {
  const start = day?.start || fallback.start || "09:00"
  const end = day?.end || fallback.end || "18:00"
  const enabled = Boolean(day?.enabled)
  if (enabled && start >= end) {
    return { enabled: false, start, end }
  }
  return { enabled, start, end }
}

function sanitizeOffer<T extends {
  name?: string
  description?: string
  cost?: unknown
  lowest_sale_price?: unknown
  target_sale_price?: unknown
}>(item: T) {
  return {
    ...item,
    name: item.name?.trim() || "",
    description: item.description || "",
    cost: nonNegativeNumber(item.cost),
    lowest_sale_price: nonNegativeNumber(item.lowest_sale_price),
    target_sale_price: nonNegativeNumber(item.target_sale_price),
  }
}

export function sanitizeOnboardingValues(
  values: SiteOnboardingValues
): SiteOnboardingValues {
  return {
    ...values,
    name: values.name?.trim() || "",
    url: normalizeSiteUrl(values.url || ""),
    description: values.description || "",
    logo_url: values.logo_url || "",
    products: (values.products || []).filter(hasName).map(sanitizeOffer),
    services: (values.services || []).filter(hasName).map(sanitizeOffer),
    business_hours: (values.business_hours || []).filter(hasName).map((hours) => ({
      ...hours,
      name: hours.name.trim(),
      timezone: hours.timezone || DEFAULT_TIMEZONE,
      respectHolidays: hours.respectHolidays !== false,
      days: Object.fromEntries(
        DAY_KEYS.map((day) => [
          day,
          sanitizeDay(hours.days?.[day], DEFAULT_DAYS[day]),
        ])
      ) as BusinessDays,
    })),
    locations: (values.locations || [])
      .filter(hasName)
      .map((location) => ({
        ...location,
        name: location.name.trim(),
        restrictions: {
          enabled: Boolean(location.restrictions?.enabled),
          included_addresses: (location.restrictions?.included_addresses || []).filter(hasName),
          excluded_addresses: (location.restrictions?.excluded_addresses || []).filter(hasName),
        },
      })),
  }
}

export function getRequiredFieldErrors(values: SiteOnboardingValues): {
  name?: string
  url?: string
} {
  const errors: { name?: string; url?: string } = {}
  const name = values.name?.trim() || ""
  const url = values.url?.trim() || ""

  if (!name) errors.name = "Project name is required"
  else if (name.length < 2) errors.name = "Project name must be at least 2 characters"

  if (!url) errors.url = "Site URL is required"
  else if (!isUsableSiteUrl(url)) errors.url = "Must be a valid URL (e.g. https://example.com)"

  return errors
}

export function canProceedFromStep(
  stepId: number,
  values: SiteOnboardingValues
): boolean {
  if (stepId === ONBOARDING_STEP.BASIC_INFO) {
    return Object.keys(getRequiredFieldErrors(values)).length === 0
  }
  return true
}

export function prepareOnboardingSubmit(values: SiteOnboardingValues):
  | { ok: true; data: SiteOnboardingValues }
  | { ok: false; data: SiteOnboardingValues; error: ZodError } {
  const sanitized = sanitizeOnboardingValues(values)
  const parsed = siteOnboardingSchema.safeParse(sanitized)
  if (!parsed.success) {
    return { ok: false, data: sanitized, error: parsed.error }
  }
  return { ok: true, data: parsed.data }
}

export function getFirstErrorStep(error: ZodError): number {
  const invalidFields = new Set(error.issues.map((issue) => issue.path[0]))
  return steps.find((step) => step.fields.some((field) => invalidFields.has(field)))?.id
    ?? ONBOARDING_STEP.BASIC_INFO
}

export function getValidationErrorMessage(error: ZodError): string {
  const first = error.issues[0]
  if (first?.message) {
    return first.message
  }
  return "Please complete the required fields to create your project"
}

export function getCreateSiteErrorMessage(error: unknown): string {
  const err = error as { message?: string; code?: string; details?: string } | undefined
  const message = err?.message || ""
  const details = err?.details || ""
  const combined = `${message} ${details}`.toLowerCase()

  if (combined.includes("not authenticated")) {
    return "You need to sign in to create a project"
  }
  if (err?.code === "42501" || combined.includes("row-level security")) {
    return "You do not have permission to create a project"
  }
  if (combined.includes("payload") || combined.includes("too large") || combined.includes("request entity")) {
    return "The logo is too large. Try a smaller image or skip it for now."
  }
  if (message.trim()) return message
  return "Error creating project"
}

/**
 * Chrome (especially Windows) can paint autofilled values without firing React
 * onChange. Read the native inputs so Next/submit sees what the user sees.
 */
export function readAutofilledBasicFields(
  formElement: Pick<HTMLFormElement, "querySelector"> | null | undefined,
  current: { name?: string; url?: string }
): { name?: string; url?: string } {
  if (!formElement) return {}

  const nameInput = formElement.querySelector<HTMLInputElement>('input[name="name"]')
  const urlInput = formElement.querySelector<HTMLInputElement>('input[name="url"]')
  const next: { name?: string; url?: string } = {}

  if (nameInput?.value && nameInput.value !== (current.name || "")) {
    next.name = nameInput.value
  }
  if (urlInput?.value && urlInput.value !== (current.url || "")) {
    next.url = urlInput.value
  }

  return next
}
