import type { Lead } from "./types"

export type AttributionLead = Pick<Lead, "id" | "name"> & Partial<Pick<Lead,
  "site_id" | "segment_id" | "campaign_id" | "assignee_id" | "origin" | "status" | "email" | "phone"
>>

export const sources = ["makinari", "website", "email", "whatsapp", "linkedin", "facebook", "instagram",
  "google", "newsletter", "social", "referral", "phone", "sms", "pos", "shop", "marketplace"]
export const mediums = ["email", "whatsapp", "sms", "social", "referral", "chat", "qr", "cpc", "direct"]
export const contents = ["introduction", "follow_up", "demo", "proposal", "offer", "onboarding", "re_engagement"]

export function suggestedMedium(source: string, lead: AttributionLead) {
  if (["whatsapp", "email", "sms", "referral"].includes(source)) return source
  if (["linkedin", "facebook", "instagram", "social"].includes(source)) return "social"
  if (source === "newsletter") return "email"
  if (source === "phone" && lead.phone) return "sms"
  return lead.email ? "email" : lead.phone ? "whatsapp" : "direct"
}

export function attributionDefaults(lead: AttributionLead, userId: string) {
  // Origin can contain arbitrary imported text. Never copy it into a public link verbatim.
  const origin = lead.origin?.trim().toLowerCase() ?? ""
  const source = sources.includes(origin) ? origin : "makinari"
  const content = lead.status === "new" ? "introduction" : lead.status === "converted" ? "onboarding"
    : lead.status === "cold" || lead.status === "lost" ? "re_engagement" : "follow_up"
  return {
    lead_id: lead.id,
    user_id: userId,
    segment_id: lead.segment_id ?? "",
    utm_campaign: lead.campaign_id ?? "",
    utm_source: source,
    utm_medium: suggestedMedium(source, lead),
    utm_content: content,
    utm_term: "",
  }
}

export type AttributionParams = ReturnType<typeof attributionDefaults>

export function attributionOrigin(destination: string) {
  try {
    const url = new URL(destination.trim())
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null
    return url.origin
  } catch {
    return null
  }
}

export function buildLeadAttributionUrl(destination: string, params: AttributionParams, reference: string) {
  if (!attributionOrigin(destination) || !reference) return null
  const url = new URL(destination.trim())
  // The server resolves the recipient and team member. Neither ID is public link data.
  for (const key of ["lead_id", "user_id"]) url.searchParams.delete(key)
  const fields = {
    mk_ref: reference, segment_id: params.segment_id, campaign_id: params.utm_campaign,
    utm_campaign: params.utm_campaign, utm_source: params.utm_source, utm_medium: params.utm_medium,
    utm_content: params.utm_content, utm_term: params.utm_term,
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value.trim()) url.searchParams.set(key, value.trim())
    else url.searchParams.delete(key)
  }
  return url.href
}