"use server"

import { z } from "zod"
import type { PosCustomer } from "@/app/pos/customer-search"
import { reservationReadClient } from "./read-access"

const searchInput = z.object({
  siteId: z.union([z.string().uuid(), z.string().regex(/^demo-[a-z0-9-]{1,80}$/)]),
  query: z.string().trim().max(200),
})

const searchFields = ["name", "email", "personal_email", "phone", "company->>name"]

export async function searchReservationCustomers(siteId: string, query: string): Promise<
  { leads: PosCustomer[]; error?: true }
> {
  const input = searchInput.safeParse({ siteId, query })
  if (!input.success) return { leads: [], error: true }

  try {
    const db = await reservationReadClient(input.data.siteId)
    let request = db.from("leads")
      .select("id, site_id, name, email, personal_email, phone, company, companies(name)")
      .eq("site_id", input.data.siteId)
    if (input.data.query) {
      const pattern = JSON.stringify(`%${input.data.query.replace(/[\\%_]/g, "\\$&")}%`)
      request = request.or(searchFields.map(field => `${field}.ilike.${pattern}`).join(","))
    }
    const { data, error } = await request.order("created_at", { ascending: false })
      .order("id").limit(30).abortSignal(AbortSignal.timeout(8_000))
    if (error || !Array.isArray(data)) return { leads: [], error: true }
    return { leads: data as PosCustomer[] }
  } catch {
    return { leads: [], error: true }
  }
}