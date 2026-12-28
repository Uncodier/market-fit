'use server'

import { z } from 'zod'
import { authorized } from '../access'
import { unavailable, type Scope } from '../model'

const selection=z.object({lead:z.string().uuid(),deal:z.string().uuid().optional(),plan:z.string().uuid().optional(),
  employee:z.string().trim().min(1).max(100).optional()}).strict()

export async function loadValues(scope:Scope,input:z.infer<typeof selection>) {
  return authorized<Record<string,string>>(scope,async db=>{
    const parsed=selection.safeParse(input)
    if (!parsed.success) return {error:unavailable}
    const {lead,plan,deal,employee}=parsed.data
    const access=await db.rpc('read_workspace_screen_scope',{p_site_id:scope.site})
    const blocked=access.data?.blocked_screens
    if (access.error || !Array.isArray(blocked) || blocked.includes('contractTemplates') ||
        (employee && blocked.includes('organizationChart'))) return {error:unavailable}
    const {data,error}=await db.from('leads').select('name,email,phone,position,company:companies(name)')
      .eq('site_id',scope.site).eq('id',lead).maybeSingle()
    if (error || !data) return {error:unavailable}
    const values:Record<string,string>={}
    function put(key:string,value:unknown) {
      if (typeof value==='string' && value.trim() && !value.includes('{{')) values[`{{${key}}}`]=value
    }
    put('lead.name',data.name);put('lead.email',data.email);put('lead.phone',data.phone)
    put('lead.position',data.position);put('company.name',data.company?.name)
    if (plan) {
      const result=await db.from('subscriptions').select('item:catalog_items!inner(name,site_id)')
        .eq('site_id',scope.site).eq('id',plan).eq('lead_id',lead).eq('item.site_id',scope.site).eq('status','active').maybeSingle()
      if (result.error || !result.data) return {error:unavailable}
      put('subscription.name',result.data.item.name)
    }
    if (deal) {
      const result=await db.from('deals').select('name,deal_leads!inner(lead_id)').eq('site_id',scope.site)
        .eq('id',deal).eq('deal_leads.lead_id',lead).maybeSingle()
      if (result.error || !result.data) return {error:unavailable}
      put('deal.name',result.data.name)
    }
    if (employee) {
      const result=await db.from('attendance_employees').select('display_name,job_title,department')
        .eq('site_id',scope.site).eq('employment_active',true).eq('employee_number',employee).maybeSingle()
      if (result.error || !result.data) return {error:'Active employee unavailable. Check the employee number.'}
      put('employee.name',result.data.display_name);put('employee.title',result.data.job_title);put('employee.department',result.data.department)
    }
    return {data:values}
  })
}