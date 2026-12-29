"use server"

import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { userCanOnSite } from "@/lib/permissions/site-access"
import { attributionOrigin, type AttributionParams } from "./attribution-url"

const uuid = z.string().uuid()
const optionalId = uuid.or(z.literal("")).transform(value => value || null)
const input = z.object({
  siteId: uuid, origin: z.string().max(512).refine(value => attributionOrigin(value) === value),
  lead_id: uuid, user_id: optionalId, segment_id: optionalId, utm_campaign: optionalId,
  utm_source: z.string().trim().min(1).max(64), utm_medium: z.string().trim().min(1).max(64),
  utm_content: z.string().trim().max(64), utm_term: z.string().trim().max(512),
}).strict()

export async function issueLeadAttributionLink(request: AttributionParams & { siteId: string; origin: string }) {
  const parsed = input.safeParse(request)
  if (!parsed.success) return { error: "Invalid attribution settings." }
  const { siteId, origin, lead_id, user_id, segment_id, utm_campaign, ...tags } = parsed.data
  try {
    const db = await createClient(true)
    const { data: { user }, error } = await db.auth.getUser()
    if (error || !user || !await userCanOnSite(db, siteId, "insert")) return { error: "Not authorized to create links." }
    const lead = await db.from("leads").select("id").eq("site_id", siteId).eq("id", lead_id).maybeSingle()
    if (lead.error || !lead.data) return { error: "Lead not available in this site." }
    const result = await db.rpc("issue_lead_attribution_link", {
      p_site: siteId, p_lead: lead_id, p_member: user_id, p_segment: segment_id,
      p_campaign: utm_campaign, p_origin: origin, p_tags: tags,
    })
    if (!result.error && uuid.safeParse(result.data).success) return { reference: result.data as string }
    if (result.error?.code === "PGRST202") return { error: "Attribution links require the database update." }
    return { error: "Could not create the link. Check your access and selected options." }
  } catch {
    return { error: "Could not create the attribution link. Try again." }
  }
}