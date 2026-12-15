import "server-only"
import { z } from "zod"
import { isWorkerDispatchAuthorized } from "@/lib/auth/worker-dispatch"
import { createServiceClient } from "@/lib/supabase/server"
import { processAutoTopUpSite } from "./process"
import { createWorkerStripe } from "./stripe-budget"

export const maxDuration = 300
const candidateSchema = z.array(z.object({ site_id: z.string().uuid() })).max(20)

/** Each site serializes in PostgreSQL; stop admission well before the function deadline. */
export async function POST(request: Request) {
  if (!isWorkerDispatchAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!process.env.STRIPE_SECRET_KEY) return Response.json({ error: "Stripe unavailable" }, { status: 503 })
  const started = Date.now()
  const admissionDeadline = started + 180_000
  // Leave the last 40 seconds for database settlement and the final response.
  const stripeDeadline = started + 260_000
  try {
    const service = await createServiceClient(true, { access: 'system' })
    const { data, error } = await service.rpc("list_credit_auto_top_up_candidates", { p_limit: 20 })
    if (error) throw new Error("Top-up candidates unavailable")
    const candidates = candidateSchema.parse(data)
    const stripe = createWorkerStripe(process.env.STRIPE_SECRET_KEY, stripeDeadline)
    const results: Array<{siteId: string; outcome: string}> = []
    for (const siteId of new Set(candidates.map(row => row.site_id))) {
      if (Date.now() >= admissionDeadline) break
      try { results.push({ siteId, outcome: await processAutoTopUpSite(stripe, siteId, stripeDeadline) }) }
      catch { results.push({ siteId, outcome: "needs_reconciliation" }) }
    }
    return Response.json({ results, deferred: candidates.length - results.length }, { headers: { "Cache-Control": "no-store" } })
  } catch {
    return Response.json({ error: "Automatic top-up worker unavailable" }, { status: 503 })
  }
}
