'use server'

import { z } from 'zod'
import { authorized } from './access'
import { getSubscriptionDetail } from '@/app/subscriptions/actions'
import { denied, draftSchema, filtersSchema, unavailable, type ContractDetail, type ContractList,
  type Draft, type Filters, type Result, type Scope, type Version } from './model'

const uuid = z.string().uuid()
const settings=z.object({expiration:z.number().int().min(1).max(90),ordered:z.boolean(),collection:z.boolean()}).strict()
export async function contractSettings(scope:Scope,input?:z.infer<typeof settings>) {
  return authorized<z.infer<typeof settings>>(scope,async db=>{
    const table=db.from('sales_contract_settings')
    if (input!==undefined) {
      const parsed=settings.safeParse(input)
      if (!parsed.success) return {error:'Check the expiration period.'}
      const {error}=await table.upsert({...parsed.data,site_id:scope.site},{onConflict:'site_id'})
      if (error) return {error:'Only the owner can change contract settings.'}
      return {data:parsed.data}
    }
    const {data,error}=await table.select('expiration,ordered,collection').eq('site_id',scope.site).maybeSingle()
    if(error) return {error:unavailable}
    return {data:data || {expiration:14,ordered:true,collection:false}}
  })
}

export async function contractSummary(scope:Scope,month:string) {
  return authorized<{count:number;sent:number;completed:number;average_hours:number|null;calendar:Array<{id:string;day:string;title:string;kind:string}>;
    financial:Array<{currency:string;invoiced:number;outstanding:number;settled:number}>}>(scope,async db=>{
    if(!z.string().date().safeParse(month).success) return {error:unavailable}
    const {data,error}=await db.rpc('contract_summary',{p_site:scope.site,p_month:month})
    return error || !data ? {error:unavailable} : {data}
  })
}
const conflict = 'The revision or source terms changed. Keep your edits and compare with the latest version before saving.'

export async function listContracts(scope: Scope, input: Filters): Promise<Result<ContractList>> {
  const parsed = filtersSchema.safeParse(input)
  if (!parsed.success) return { error: 'Invalid filters.' } as const
  const { q, status, page, sort } = parsed.data
  return authorized<ContractList>(scope, async db => {
    const { data, error } = await db.rpc('list_sales_contracts', { p_site: scope.site, p_query: q, p_status: status, p_sort: sort, p_page: page })
    if (error || !Array.isArray(data?.rows)) return { error: unavailable }
    return { data }
  })
}

export async function readContract(scope: Scope, id: string) {
  return authorized<ContractDetail>(scope, async db => {
    if (!uuid.safeParse(id).success) return { error: 'Contract not found.' }
    const { data, error } = await db.from('sales_contracts')
      .select('id,title,revision,created_at,updated_at,body,paper_size,signing_layout,recipients,status,renewal,lead_id,deal_id,quotation_id,subscription_id,predecessor,relation,terms,lead:leads(name)')
      .eq('site_id',scope.site).eq('id',id).maybeSingle()
    if (error) return { error: unavailable }
    if (!data?.lead) return { error: 'Contract not found.' }
    const history = await db.from('sales_contract_versions').select('revision,created_at,status:snapshot->>status')
      .eq('site_id',scope.site).eq('contract_id',id).lte('revision',data.revision).order('revision',{ ascending:false }).limit(30)
    if (history.error || history.data?.[0]?.revision !== data.revision) return { error: unavailable }
    const billing = data.subscription_id ? await getSubscriptionDetail(scope.site,data.subscription_id) : null
    if (billing && (!billing.subscription || billing.subscription.lead.id !== data.lead_id)) return { error: unavailable }
    const { lead, ...row } = data
    const progress = row.status==='review' ? await db.rpc('contract_progress',{p_site:scope.site,p_id:id,p_revision:row.revision}) : null
    if (progress?.error) return {error:unavailable}
    return { data: { ...row,progress:progress?.data, customer: lead.name || 'Unnamed customer', versions: history.data as Version[], invoices: billing?.invoices } }
  })
}

export async function saveContract(scope: Scope, input: Draft): Promise<Result<{id:string;revision:number}>> {
  const parsed = draftSchema.safeParse(input)
  if (!parsed.success) return { error: 'Check the title, customer, dates and recipient names. Resolve all variables before review.' } as const
  const { id, revision, lead_id, quotation_id, subscription_id, deal_id, ...fields } = parsed.data
  return authorized<{id:string;revision:number}>(scope, async db => {
    const table = db.from('sales_contracts')
    const query = id ? table.update({ ...fields, expected_revision:revision }).eq('id',id).eq('site_id',scope.site).eq('revision',revision)
      : table.insert({ ...fields, site_id:scope.site, lead_id, quotation_id, subscription_id, deal_id })
    const { data, error } = await query.select('id,revision').maybeSingle()
    if (error?.code === '40001' || (!error && !data)) return { error: conflict }
    if (error?.code === '22023') return { error: 'Check the agreement and confirm the linked source is still valid.' }
    if (error) return { error: 'Save not confirmed. Check the collection before retrying.' }
    return { data }
  })
}

export async function previousText(scope:Scope,id:string,revision:number) {
  return authorized<{body:string}>(scope,async db=>{
    if (!uuid.safeParse(id).success || !Number.isSafeInteger(revision) || revision<1) return {error:denied}
    const {data,error}=await db.from('sales_contract_versions').select('body:snapshot->>body')
      .eq('site_id',scope.site).eq('contract_id',id).eq('revision',revision).maybeSingle()
    if (error || typeof data?.body!=='string') return {error:unavailable}
    return {data:{body:data.body}}
  })
}

export async function followup(scope:Scope,id:string,revision:number,kind:'renewal'|'amendment'|'duplicate',plan:string|null) {
  return authorized<string>(scope,async db=>{
    if (!uuid.safeParse(id).success || !Number.isSafeInteger(revision) || revision<1 || !uuid.nullable().safeParse(plan).success ||
      !['renewal','amendment','duplicate'].includes(kind)) return {error:denied}
    const {data,error}=await db.rpc('contract_followup',{p_site:scope.site,p_id:id,p_revision:revision,p_kind:kind,p_plan:plan})
    return error || !uuid.safeParse(data).success ? {error:unavailable} : {data}
  })
}

export async function contractCustomers(scope: Scope, search: string, deal?:string) {
  return authorized<{id:string; label:string}[]>(scope, async db => {
    if (!z.string().max(120).safeParse(search).success || (deal !== undefined && !uuid.safeParse(deal).success)) return { error: unavailable }
    const query = db.from('leads').select(deal ? 'id,name,deal_leads!inner(deal_id,deals!inner(site_id))' : 'id,name').eq('site_id',scope.site)
    if (deal) query.eq('deal_leads.deal_id',deal).eq('deal_leads.deals.site_id',scope.site)
    const { data, error } = await query
      .ilike('name',`%${search.replace(/[\\%_]/g,'\\$&')}%`).order('name').order('id').limit(25)
    if (error) return { error: unavailable }
    return { data: data.map((lead:{id:string;name:string}) => ({ id:lead.id, label:`${lead.name} · ${lead.id.slice(0,8)}` })) }
  })
}

export async function contractOrigin(scope:Scope, kind:'lead'|'deal'|'subscription', id:string) {
  return authorized<{ name:string; lead?:string; plan?:string; deal?:string }>(scope,async db => {
    if (!uuid.safeParse(id).success || !['lead','deal','subscription'].includes(kind)) return {error:denied}
    if (kind==='subscription') {
      const {data,error} = await db.from('subscriptions').select('lead_id,lead:leads!inner(name,site_id),item:catalog_items!inner(name,site_id)')
        .eq('site_id',scope.site).eq('id',id).eq('lead.site_id',scope.site).eq('item.site_id',scope.site).eq('status','active').maybeSingle()
      return error || !data ? {error:unavailable} : {data:{name:`${data.lead.name} · ${data.item.name}`,lead:data.lead_id,plan:id}}
    }
    const {data,error}=await db.from(kind==='lead' ? 'leads' : 'deals').select('name').eq('site_id',scope.site).eq('id',id).maybeSingle()
    if (error || !data) return {error:unavailable}
    return {data:kind==='lead' ? {name:data.name,lead:id} : {name:data.name,deal:id}}
  })
}

export async function contractPlans(scope: Scope, lead: string) {
  return authorized<{id:string; label:string}[]>(scope, async db => {
    if (!uuid.safeParse(lead).success) return { error: denied }
    const { data, error } = await db.from('subscriptions').select('id,item:catalog_items!inner(name,site_id)')
      .eq('site_id',scope.site).eq('item.site_id',scope.site).eq('lead_id',lead).eq('status','active').order('id').limit(50)
    if (error) return { error: unavailable }
    return { data: data.map((plan:{id:string;item:{name:string}}) => ({ id:plan.id,label:`${plan.item.name} · ${plan.id.slice(0,8)}` })) }
  })
}

export async function contractQuote(scope: Scope, id: string) {
  return authorized<{lead_id:string;customer:string;deal_id:string|null;amount:number;currency:string}>(scope, async db => {
    if (!uuid.safeParse(id).success) return { error: 'Invalid quotation.' }
    const { data, error } = await db.from('quotations').select('lead_id,deal_id,total,currency,valid_until,lead:leads!inner(name,site_id)')
      .eq('site_id',scope.site).eq('lead.site_id',scope.site).eq('id',id).eq('status','accepted').eq('purpose','sales').maybeSingle()
    if (error || !data || (data.valid_until && Date.parse(data.valid_until) <= Date.now()) || !/^[A-Z]{3}$/.test(data.currency)) {
      return { error:'An accessible, unexpired and accepted sales quotation is required.' }
    }
    return { data: { lead_id:data.lead_id, deal_id:data.deal_id, customer:data.lead.name, amount:data.total, currency:data.currency } }
  })
}