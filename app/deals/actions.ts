import type { PostgrestSingleResponse } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/client"
import { z } from "zod"
import { findOrCreateCompany } from "@/app/companies/actions"
import { Deal, DealContact, DealOwner, OPEN_DEAL_STAGES } from "./types"
import { userCanOnSite } from '@/lib/permissions/site-access'
import { getDemoSiteId } from '@/lib/demo-utils'

type OwnerProfile = { id: string; email: string | null; name: string | null }
type DealTask = NonNullable<Deal["next_task"]> & { deal_id: string }

export async function getDeals(siteId: string): Promise<{
  deals: Deal[] | null; error: string | null; status?: number; code?: string
}> {
  try {
    const supabase = createClient()
    
    // Get deals with their basic fields, resolving companies
    const { data: deals, error, status }: PostgrestSingleResponse<Deal[]> = await supabase
      .from("deals")
      .select(`
        *,
        companies(name)
      `)
      .eq("site_id", siteId)
      .order("created_at", { ascending: false })

    if (error) {
      return { deals: null, error: "Failed to fetch deals", status, code: error.code }
    }
    
    // Check if we have any deals before trying to map them
    if (!deals) {
      return { deals: null, error: "Failed to fetch deals", status }
    }
    if (deals.length === 0) {
      return { deals: [], error: null }
    }
    
    // If we want deal_owners and deal_leads, we should fetch them too.
    const dealIds = deals.map(d => d.id)
    
    let dealOwners: DealOwner[] = []
    let dealContacts: DealContact[] = []
    let dealTasks: DealTask[] = []
    if (dealIds.length > 0) {
      const { data: owners }: PostgrestSingleResponse<DealOwner[]> = await supabase
        .from("deal_owners")
        .select(`
          *
        `)
        .in("deal_id", dealIds)
        
      dealOwners = owners || []
      
      if (dealOwners.length > 0) {
        const userIds = [...new Set(dealOwners.map(o => o.user_id))]
        const { data: profiles }: PostgrestSingleResponse<OwnerProfile[]> = await supabase
          .from("profiles")
          .select("id, email, name")
          .in("id", userIds)
          
        if (profiles) {
          dealOwners = dealOwners.map(o => {
            const profile = profiles.find(p => p.id === o.user_id)
            return { ...o, user: { id: o.user_id, email: profile?.email || "Unknown User", name: profile?.name || undefined } }
          })
        }
      }

      const { data: contacts }: PostgrestSingleResponse<DealContact[]> = await supabase
        .from("deal_leads")
        .select(`
          *,
          lead:leads(name, email, id)
        `)
        .in("deal_id", dealIds)
        
      dealContacts = contacts || []

      // Fetch pending tasks to find next activity
      const { data: tasks }: PostgrestSingleResponse<DealTask[]> = await supabase
        .from("tasks")
        .select(`
          id,
          deal_id,
          title,
          scheduled_date,
          type
        `)
        .in("deal_id", dealIds)
        .eq("status", "pending")
        .order("scheduled_date", { ascending: true, nullsFirst: false })
        
      dealTasks = tasks || []
    }

    // Attach owners, contacts and next task to deals
    const normalizedDeals = deals.map(deal => {
      const dTasks = dealTasks.filter(t => t.deal_id === deal.id)
      const nextTask = dTasks.length > 0 ? dTasks[0] : null
      
      return {
        ...deal,
        owners: dealOwners.filter((o) => o.deal_id === deal.id),
        contacts: dealContacts.filter((c) => c.deal_id === deal.id),
        next_task: nextTask
      }
    })

    return { deals: normalizedDeals, error: null }
  } catch (error: unknown) {
    const metadata = error && typeof error === "object" ? error as Record<string, unknown> : {}
    return {
      deals: null,
      error: "Failed to fetch deals",
      ...(typeof metadata.status === "number" && Number.isFinite(metadata.status) ? { status: metadata.status } : {}),
      ...(typeof metadata.code === "string" ? { code: metadata.code } : {}),
    }
  }
}

export async function getDealById(id: string) {
  try {
    const supabase = createClient()
    
      const { data: deal, error }: PostgrestSingleResponse<Deal> = await supabase
        .from("deals")
        .select(`
          *,
          companies(name, website, industry, id)
        `)
        .eq("id", id)
        .single()

    if (error) {
      if (error.code === '42P01') {
        return { deal: null, error: "Deals table does not exist" }
      }
      return { deal: null, error: error.message || "Failed to fetch deal" }
    }
    
    // Fetch owners
    const { data: ownersData, error: ownersError }: PostgrestSingleResponse<DealOwner[]> = await supabase
      .from("deal_owners")
      .select(`*`)
      .eq("deal_id", id)

    if (ownersError) {
      console.error("Error fetching deal owners:", ownersError)
    }
    
    let owners = ownersData || []
    
    // Fetch profiles for owners if any exist
    if (owners.length > 0) {
      const userIds = owners.map(o => o.user_id)
      const { data: profiles }: PostgrestSingleResponse<OwnerProfile[]> = await supabase
        .from("profiles")
        .select("id, email, name")
        .in("id", userIds)
        
      if (profiles) {
        owners = owners.map(o => {
          const profile = profiles.find(p => p.id === o.user_id)
          return { ...o, user: { id: o.user_id, email: profile?.email || "Unknown User", name: profile?.name || undefined } }
        })
      }
    }
      
    // Fetch contacts (leads)
    const { data: contacts } = await supabase
      .from("deal_leads")
      .select(`
        *,
        lead:leads(*)
      `)
      .eq("deal_id", id)

    // Fetch next task
    const { data: tasks } = await supabase
      .from("tasks")
      .select(`
        id,
        deal_id,
        title,
        scheduled_date,
        type
      `)
      .eq("deal_id", id)
      .eq("status", "pending")
      .order("scheduled_date", { ascending: true, nullsFirst: false })
      .limit(1)
      
    const nextTask = tasks && tasks.length > 0 ? tasks[0] : null
      
    return { 
      deal: {
        ...deal,
        owners: owners || [],
        contacts: contacts || [],
        next_task: nextTask
      } as Deal, 
      error: null 
    }
  } catch (error: any) {
    console.error("Error fetching deal:", error)
    return { deal: null, error: error.message || "Failed to fetch deal" }
  }
}

export async function findOrCreateDeal(siteId: string, name: string) {
  try {
    const supabase = createClient()
    const { data: existing, error: searchError } = await supabase
      .from("deals")
      .select("id")
      .eq("site_id", siteId)
      .eq("name", name)
      .limit(1)
      .maybeSingle()

    if (searchError) throw searchError
    if (existing) return { deal: existing, error: null }

    const { deal, error: createError } = await createDeal({
      site_id: siteId,
      name,
      stage: "prospecting",
      status: "open",
      currency: "usd",
    })

    if (createError) throw new Error(createError)
    return { deal, error: null }
  } catch (error: any) {
    console.error("Error in findOrCreateDeal:", error)
    return { deal: null, error: error.message }
  }
}

export async function createDeal(data: Partial<Deal>) {
  try {
    const supabase = createClient()
    
    // Auth context
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error("Not authenticated")

    // If company string is provided, try to find or create it
    let company_id = data.company_id
    if (!company_id && data.company) {
      if (typeof data.company === 'string') {
        const result = await findOrCreateCompany(data.company)
        if (result && !result.error && result.company) company_id = result.company.id
      } else if (data.company.name) {
        const result = await findOrCreateCompany(data.company.name)
        if (result && !result.error && result.company) company_id = result.company.id
      }
    }

    const { data: newDeal, error } = await supabase
      .from("deals")
      .insert({
        name: data.name,
        amount: data.amount,
        currency: data.currency || 'USD',
        stage: data.stage || 'prospecting',
        status: data.status || 'open',
        company_id: company_id,
        site_id: data.site_id,
        expected_close_date: data.expected_close_date,
        notes: data.notes,
        qualification_score: data.qualification_score || 0,
        qualification_criteria: data.qualification_criteria || {}
      })
      .select()
      .single()

    if (error) return { deal: null, error: error.message || "Failed to create deal" }

    // By default, add the creator as an owner
    await supabase
      .from("deal_owners")
      .insert({
        deal_id: newDeal.id,
        user_id: user.id
      })

    return { deal: newDeal as Deal, error: null }
  } catch (error: any) {
    console.error("Error creating deal:", error)
    return { deal: null, error: error.message || "Failed to create deal" }
  }
}

export async function updateDeal(data: Partial<Deal>, expectedUpdatedAt?: string) {
  try {
    if (!data.id) throw new Error("Deal ID is required")
    
    const supabase = createClient()
    const boardMove = expectedUpdatedAt !== undefined
    if (boardMove) {
      const valid = z.object({ id: z.string().uuid(), company_id: z.string().uuid(), site_id: z.string().uuid() }).strict().safeParse(data)
      if (getDemoSiteId() || !valid.success || !z.string().datetime({ offset: true }).safeParse(expectedUpdatedAt).success ||
          !await userCanOnSite(supabase, valid.data.site_id, 'update')) return { deal: null, error: 'Deal update denied.' }
      const relation = await supabase.from('companies').select('id').eq('id', valid.data.company_id).maybeSingle()
      if (relation.error || !relation.data) return { deal: null, error: 'Select an available company.' }
    }
    
    // If company string is provided, try to find or create it
    let company_id = data.company_id
    if (!company_id && data.company) {
      if (typeof data.company === 'string') {
        const result = await findOrCreateCompany(data.company)
        if (result && !result.error && result.company) company_id = result.company.id
      } else if (data.company.name) {
        const result = await findOrCreateCompany(data.company.name)
        if (result && !result.error && result.company) company_id = result.company.id
      }
    }

    const updatePayload: any = {
      name: data.name,
      amount: data.amount,
      currency: data.currency,
      stage: data.stage,
      status: data.status,
      expected_close_date: data.expected_close_date,
      notes: data.notes,
      qualification_score: data.qualification_score,
      qualification_criteria: data.qualification_criteria,
      sales_order_id: data.sales_order_id
    }
    
    if (company_id !== undefined) {
      updatePayload.company_id = company_id
    }

    const query = supabase
      .from("deals")
      .update(boardMove ? { company_id } : updatePayload)
      .eq("id", data.id)
    if (data.site_id) query.eq('site_id', data.site_id)
    if (boardMove) query.eq('updated_at', expectedUpdatedAt).eq('status', 'open')
      .in('stage', OPEN_DEAL_STAGES)
      .is('sales_order_id', null).is('accepted_quotation_id', null)
    const { data: updatedDeal, error } = await query.select().single()

    if (error) return { deal: null, error: error.message || "Failed to update deal" }
    return { deal: updatedDeal as Deal, error: null }
  } catch (error: any) {
    console.error("Error updating deal:", error)
    return { deal: null, error: error.message || "Failed to update deal" }
  }
}

export async function deleteDeal(id: string) {
  if (!z.string().uuid().safeParse(id).success) return { error: "Invalid deal ID" }

  try {
    const supabase = createClient()
    const { data, error } = await supabase.from("deals").delete().eq("id", id).select("id")
    if (error) return { error: "Failed to delete deal" }
    if (!data || data.length !== 1 || data[0].id !== id) {
      return { error: "Deal not found or you don't have permission to delete it" }
    }
    return { error: null }
  } catch {
    return { error: "Failed to delete deal" }
  }
}

// Contacts (Leads linked to deal)
export async function addDealContact(dealId: string, leadId: string, role: string = '', isPrimary: boolean = false) {
  try {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("deal_leads")
      .insert({
        deal_id: dealId,
        lead_id: leadId,
        role: role,
        is_primary: isPrimary
      })
      .select()
      .single()

    if (error) return { contact: null, error: error.message || "Failed to add contact" }
    return { contact: data, error: null }
  } catch (error: any) {
    return { error: error.message || "Failed to add contact" }
  }
}

export async function removeDealContact(dealId: string, leadId: string) {
  try {
    const supabase = createClient()
    const { error } = await supabase
      .from("deal_leads")
      .delete()
      .match({ deal_id: dealId, lead_id: leadId })

    if (error) return { error: error.message || "Failed to remove contact" }
    return { error: null }
  } catch (error: any) {
    return { error: error.message || "Failed to remove contact" }
  }
}

// Owners (Users linked to deal)
export async function addDealOwner(dealId: string, userId: string) {
  try {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("deal_owners")
      .insert({
        deal_id: dealId,
        user_id: userId
      })
      .select()
      .single()

    if (error) return { owner: null, error: error.message || "Failed to add owner" }
    return { owner: data, error: null }
  } catch (error: any) {
    return { error: error.message || "Failed to add owner" }
  }
}

export async function removeDealOwner(dealId: string, userId: string) {
  try {
    const supabase = createClient()
    const { error } = await supabase
      .from("deal_owners")
      .delete()
      .match({ deal_id: dealId, user_id: userId })

    if (error) return { error: error.message || "Failed to remove owner" }
    return { error: null }
  } catch (error: any) {
    return { error: error.message || "Failed to remove owner" }
  }
}

export async function getSiteQualificationCriteriaKeys(siteId: string) {
  try {
    const supabase = createClient()
    
    // We only fetch the qualification_criteria column
    const { data, error }: PostgrestSingleResponse<Array<Pick<Deal, "qualification_criteria">>> = await supabase
      .from("deals")
      .select("qualification_criteria")
      .eq("site_id", siteId)
      
    if (error) {
      if (error.code === '42P01') {
        return { keys: [], error: null }
      }
      return { keys: [], error: error.message || "Failed to fetch criteria" }
    }
    
    if (!data || data.length === 0) return { keys: [], error: null }
    
    const uniqueKeys = new Set<string>()
    data.forEach(deal => {
      if (deal.qualification_criteria && typeof deal.qualification_criteria === 'object') {
        Object.keys(deal.qualification_criteria).forEach(key => uniqueKeys.add(key))
      }
    })
    
    return { keys: Array.from(uniqueKeys), error: null }
  } catch (error: any) {
    console.error("Error fetching qualification criteria keys:", error)
    return { keys: [], error: error.message || "Failed to fetch criteria" }
  }
}
