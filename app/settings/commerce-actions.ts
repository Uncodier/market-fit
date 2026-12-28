"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { isScreenBlocked } from "@/lib/auth/screen-access"
import { isKnownDemoSite } from "@/lib/demo-data/registry"
import { userCanOnSite } from "@/lib/permissions/site-access"
import { readWorkspaceScreenScope } from "@/lib/permissions/workspace-screen-scope"
import { createClient } from "@/lib/supabase/server"
import { commercePolicies, readPolicies, type CommercePolicies } from "./commerce-policies"

async function loadCommerce(siteId: string) {
  z.string().uuid().parse(siteId)
  const db = await createClient()
  const { data: { user }, error: authError } = await db.auth.getUser()
  if (authError || !user || user.is_anonymous) throw new Error("Sign in required")
  const scope = await readWorkspaceScreenScope(db, user.id, siteId, AbortSignal.timeout(8000))
  if (scope.status !== "ready" || !scope.role || isScreenBlocked(scope.role, scope.blockedScreens, "commerceSettings")) {
    throw new Error("Commerce settings access denied")
  }
  const { data, error } = await db.from("settings").select("commerce").eq("site_id", siteId).single()
  if (error || !data) throw new Error("Commerce settings unavailable")
  return { db, commerce: data.commerce ?? {}, canEdit: !scope.locationRestricted && scope.role !== "marketing" }
}

export async function getCommerceSettings(siteId: string) {
  if (isKnownDemoSite(siteId)) {
    const { getDemoData } = await import("@/lib/demo-data")
    const demo = await getDemoData(siteId)
    const commerce = demo?.settings?.[0]?.commerce ?? {}
    // Older demo fixtures use the sale event instead of the order completion option.
    return { canEdit: false, policies: readPolicies(commerce.decrement_stock_on === "sale"
      ? { ...commerce, decrement_stock_on: "order_complete" } : commerce) }
  }
  const { commerce, canEdit } = await loadCommerce(siteId)
  return { policies: readPolicies(commerce), canEdit }
}

export async function updateCommerceSettings(siteId: string, settings: CommercePolicies) {
  const policies = commercePolicies.strict().parse(settings)
  const { db, commerce, canEdit } = await loadCommerce(siteId)
  if (!canEdit || !await userCanOnSite(db, siteId, "update")) throw new Error("Commerce settings access denied")
  const { error } = await db.from("settings").update({ commerce: { ...commerce, ...policies } })
    .eq("site_id", siteId).select("site_id").single()
  if (error) throw new Error("Unable to save commerce settings")
  revalidatePath("/settings")
  revalidatePath("/inventory")
  return { policies, canEdit }
}