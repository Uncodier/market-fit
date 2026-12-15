export const ADS_SETTINGS_TAB = "ads-connectors"
export const ADS_SETTINGS_NAV_KEY = "adsConnectors"
export const ADS_SETTINGS_HREF = `/settings?tab=${ADS_SETTINGS_TAB}`

export function getAdsSettingsTitle(t: (key: string) => string) {
  const key = `settings.tabs.${ADS_SETTINGS_TAB}`
  const label = t(key)
  return label && label !== key ? label : "Ads Connectors"
}

// Discovery shortcuts for the direct advertising toolkits in Composio's catalogue.
// Only the workspace's live toolkit detail determines availability and how to connect.
export const ADS_PLATFORMS = [
  { slug: "metaads", name: "Meta Ads" },
  { slug: "googleads", name: "Google Ads" },
  { slug: "tiktok_ads", name: "TikTok Ads" },
  { slug: "linkedin_ads", name: "LinkedIn Ads" },
  { slug: "microsoft_advertising", name: "Microsoft Advertising" },
  { slug: "snapchat", name: "Snapchat Ads" },
  { slug: "pinterest_ads", name: "Pinterest Ads" },
  { slug: "reddit_ads", name: "Reddit Ads" },
  { slug: "adroll", name: "AdRoll" },
  { slug: "google_adsense", name: "Google AdSense" },
] as const

export type AdsPlatform = typeof ADS_PLATFORMS[number]

export function adsPlatformSectionId(slug: AdsPlatform["slug"]) {
  return `ads-platform-${slug}`
}