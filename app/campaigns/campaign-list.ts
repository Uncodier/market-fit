import type { Campaign } from "@/app/types"

/** Campaign list consumers share an SWR key with callers that cache the action response. */
export function asCampaignList(value: Campaign[] | { data: Campaign[] | null } | null | undefined): Campaign[] {
  if (Array.isArray(value)) return value
  return Array.isArray(value?.data) ? value.data : []
}