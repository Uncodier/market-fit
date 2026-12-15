import type { ComponentType } from "react"
import {
  BlueskyIcon,
  FacebookIcon,
  GlobeIcon,
  InstagramIcon,
  LinkedInIcon,
  PinterestIcon,
  ThreadsIcon,
  TikTokIcon,
  TwitterIcon,
  YouTubeIcon,
} from "../ui/social-icons"

type SocialPlatformIcon = ComponentType<{
  className?: string
  size?: number
}>

export interface SocialPlatformOption {
  value: string
  label: string
  icon: SocialPlatformIcon
}

export const SOCIAL_PLATFORMS: SocialPlatformOption[] = [
  { value: "facebook", label: "Facebook", icon: FacebookIcon },
  { value: "twitter", label: "X (Twitter)", icon: TwitterIcon },
  { value: "instagram", label: "Instagram", icon: InstagramIcon },
  { value: "threads", label: "Threads", icon: ThreadsIcon },
  { value: "linkedin", label: "LinkedIn", icon: LinkedInIcon },
  { value: "youtube", label: "YouTube", icon: YouTubeIcon },
  { value: "tiktok", label: "TikTok", icon: TikTokIcon },
  { value: "pinterest", label: "Pinterest", icon: PinterestIcon },
  { value: "bluesky", label: "Bluesky", icon: BlueskyIcon },
]

export const NEW_ACCOUNT_SOCIAL_PLATFORMS = SOCIAL_PLATFORMS

const OAUTH_CONNECT_PLATFORM_VALUES = new Set([
  "facebook",
  "instagram",
  "threads",
  "twitter",
  "x",
  "youtube",
  "tiktok",
  "linkedin",
  "pinterest",
])

export function isOAuthConnectablePlatform(platform: string | undefined): boolean {
  return !!platform && OAUTH_CONNECT_PLATFORM_VALUES.has(platform)
}

export function getPlatformIcon(platform: string | undefined, size = 16) {
  if (!platform) return <GlobeIcon size={size} />

  switch (platform.toLowerCase()) {
    case "facebook":
      return <FacebookIcon size={size} />
    case "twitter":
    case "x":
      return <TwitterIcon size={size} />
    case "instagram":
      return <InstagramIcon size={size} />
    case "threads":
      return <ThreadsIcon size={size} />
    case "linkedin":
      return <LinkedInIcon size={size} />
    case "youtube":
      return <YouTubeIcon size={size} />
    case "tiktok":
      return <TikTokIcon size={size} />
    case "pinterest":
      return <PinterestIcon size={size} />
    case "bluesky":
      return <BlueskyIcon size={size} />
    default:
      return <GlobeIcon size={size} />
  }
}

const dialingRegions = [
  ["+1", "US/CA"],
  ["+52", "MX"],
  ["+55", "BR"],
  ["+54", "AR"],
  ["+57", "CO"],
  ["+56", "CL"],
  ["+51", "PE"],
  ["+58", "VE"],
  ["+593", "EC"],
  ["+598", "UY"],
  ["+507", "PA"],
  ["+506", "CR"],
  ["+44", "GB"],
  ["+49", "DE"],
  ["+33", "FR"],
  ["+39", "IT"],
  ["+34", "ES"],
  ["+31", "NL"],
  ["+351", "PT"],
  ["+32", "BE"],
  ["+41", "CH"],
  ["+43", "AT"],
  ["+46", "SE"],
  ["+45", "DK"],
  ["+47", "NO"],
  ["+358", "FI"],
  ["+48", "PL"],
  ["+420", "CZ"],
  ["+36", "HU"],
  ["+40", "RO"],
  ["+30", "GR"],
  ["+90", "TR"],
  ["+7", "RU"],
  ["+86", "CN"],
  ["+81", "JP"],
  ["+91", "IN"],
  ["+82", "KR"],
  ["+65", "SG"],
  ["+852", "HK"],
  ["+66", "TH"],
  ["+63", "PH"],
  ["+62", "ID"],
  ["+60", "MY"],
  ["+84", "VN"],
  ["+886", "TW"],
  ["+971", "AE"],
  ["+966", "SA"],
  ["+972", "IL"],
  ["+92", "PK"],
  ["+880", "BD"],
  ["+20", "EG"],
  ["+27", "ZA"],
  ["+234", "NG"],
  ["+254", "KE"],
  ["+212", "MA"],
  ["+216", "TN"],
  ["+233", "GH"],
  ["+61", "AU"],
  ["+64", "NZ"],
  ["+679", "FJ"],
] as const

export function getCountryCodes(locale: string) {
  const names = new Intl.DisplayNames([locale], { type: "region", style: "short" })
  return dialingRegions.map(([value, regions]) => ({
    value,
    label: `${value} (${regions.split("/").map(region => names.of(region)).join("/")})`,
  }))
}

export function getPlatformFields(platform: string, t: (key: string) => string) {
  switch (platform) {
    case "whatsapp":
      return {
        fields: ["phone", "phoneCode"],
        labels: {
          phone: t("settings.social.phone"),
          phoneCode: t("settings.social.countryCode"),
        },
        placeholders: {
          phone: "123456789",
        },
      }
    case "telegram":
      return {
        fields: ["handle", "url"],
        labels: {
          handle: t("settings.social.username"),
          url: t("settings.social.inviteLink"),
        },
        placeholders: {
          handle: t("settings.social.usernameExample"),
          url: "https://t.me/username",
        },
      }
    case "discord":
      return {
        fields: ["inviteCode", "url"],
        labels: {
          inviteCode: t("settings.social.inviteCode"),
          url: t("settings.social.serverUrl"),
        },
        placeholders: {
          inviteCode: t("settings.social.inviteExample"),
          url: "https://discord.gg/code",
        },
      }
    default:
      return {
        fields: ["url", "handle"],
        labels: {
          url: "URL",
          handle: t("settings.social.username"),
        },
        placeholders: {
          url: "https://example.com/profile",
          handle: t("settings.social.usernameExample"),
        },
      }
  }
}
