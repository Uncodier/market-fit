import { ADS_SETTINGS_HREF } from "@/app/settings/ads-settings-config"

export const ONBOARDING_DESTINATION = {
  DASHBOARD: "/dashboard",
  CHANNELS: "/settings?tab=channels",
  SOCIAL: "/settings?tab=social",
  ADS: ADS_SETTINGS_HREF,
} as const

export type OnboardingDestination = typeof ONBOARDING_DESTINATION[keyof typeof ONBOARDING_DESTINATION]