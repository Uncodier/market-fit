'use server'

import { z } from 'zod'
import { compose } from './composition'
import { authorized } from '../access'
import { unavailable, type Scope } from '../model'
import { change, filters, pageSize, reference, type Item, type Listing, type Reference, type Change, type Snapshot, type HistoryPage } from './schema'

const table = 'sales_contract_library'
const conflict = 'Library item changed or unavailable. Refresh the list before retrying.'
const columns = 'id,revision,title,kind,status,paper_size,updated_at'

export async function listLibrary(scope:Scope, input:z.infer<typeof filters>) {
  return authorized<Listing>(scope, async db => {
    const parsed = filters.safeParse(input)
    if (!parsed.success) return { error:unavailable }
    const { kind, page, search } = parsed.data
    const query = db.from(table).select(columns).eq('site_id',scope.site).eq('kind',kind).in('status',['approved','draft'])
    if (search.trim()) query.ilike('title',`%${search.trim().replace(/[\\%_]/g,'\\$&')}%`)
    const { data,error } = await query.order('status').order('title').order('id').range(page*pageSize,(page+1)*pageSize)
    if (error || !data) return { error:unavailable }
    return { data:{ rows:data.slice(0,pageSize), more:data.length>pageSize } }
  })
}

export async function readLibrary(scope:Scope, item:Reference, approvedOnly:boolean) {
  return authorized<Item>(scope, async db => {
    if (!reference.safeParse(item).success || typeof approvedOnly!=='boolean') return { error:conflict }
    const { data,error } = await db.from(table).select('id,revision,title,kind,status,body,paper_size,signing_layout,updated_at,clauses').eq('site_id',scope.site)
      .eq('id',item.id).eq('revision',item.revision).in('status',approvedOnly ? ['approved'] : ['approved','draft']).maybeSingle()
    if (error || !data) return { error:conflict }
    return { data }
  })
}

// The open revision is already available. Page backwards from the last visible
// revision so gaps and concurrent saves cannot shift or duplicate rows.
export async function libraryHistory(scope:Scope,item:Reference) {
  return authorized<HistoryPage>(scope,async db=>{
    if (!reference.safeParse(item).success) return {error:conflict}
    const limit=50
    const {data,error}=await db.from('sales_contract_library_versions')
      .select('revision,title,status,updated_at,paper_size').eq('site_id',scope.site)
      .eq('item_id',item.id).lt('revision',item.revision).order('revision',{ascending:false}).limit(limit+1)
    return error || !data ? {error:conflict} : {data:{rows:data.slice(0,limit),more:data.length>limit}}
  })
}

export async function libraryVersion(scope:Scope,item:Reference) {
  return authorized<Snapshot>(scope,async db=>{
    if (!reference.safeParse(item).success) return {error:conflict}
    const {data,error}=await db.from('sales_contract_library_versions')
      .select('revision,title,status,updated_at,body,paper_size,signing_layout,clauses').eq('site_id',scope.site)
      .eq('item_id',item.id).eq('revision',item.revision).maybeSingle()
    return error || !data ? {error:conflict} : {data}
  })
}

export async function clauseHeads(scope:Scope,ids:string[]) {
  return authorized<Listing['rows']>(scope,async db=>{
    if (!z.array(z.string().uuid()).min(1).max(50).safeParse(ids).success) return {error:unavailable}
    const {data,error}=await db.from(table).select(columns).eq('site_id',scope.site).eq('kind','clause')
      .in('id',ids).in('status',['approved','draft'])
    return error || !data ? {error:unavailable} : {data}
  })
}

export async function usingTemplates(scope:Scope,id:string,page:number) {
  return authorized<Listing>(scope,async db=>{
    if (!z.string().uuid().safeParse(id).success || !Number.isSafeInteger(page) || page<0 || page>10000) return {error:unavailable}
    const {data,error}=await db.from(table).select(columns).eq('site_id',scope.site).eq('kind','template')
      .in('status',['approved','draft']).filter('clauses','cs',JSON.stringify([{id}])).order('title').order('id').range(page*pageSize,(page+1)*pageSize)
    return error || !data ? {error:unavailable} : {data:{rows:data.slice(0,pageSize),more:data.length>pageSize}}
  })
}

export async function changeLibrary(scope:Scope, input:Change) {
  return authorized<Reference>(scope, async db => {
    const parsed = change.safeParse(input)
    if (!parsed.success) return { error:'Check the title and reusable text. Remove links, personal data and sensitive values.' }
    const value = parsed.data
    if (value.action==='save' && value.kind==='template' && !value.paper_size) return {error:'Choose a page size for the template.'}
    if (value.action==='save' && value.kind==='clause' && value.body.length>8000) return {error:'Clauses are limited to 8,000 characters.'}
    const library = db.from(table)
    if (value.action==='save') {
      if ((value.kind==='clause' && value.clauses?.length) || compose(value).length>30000) return {error:'Check linked clauses and total document length.'}
      const { title, body, kind, item } = value
      const format = kind==='template' ? {paper_size:value.paper_size,
        ...(value.clauses ? {clauses:value.clauses} : {}),
        ...(value.signing_layout ? {signing_layout:value.signing_layout} : {})} : {}
      const query = item ? library.update({ title,body,...format,expected_revision:item.revision }).eq('site_id',scope.site)
        .eq('kind',kind).eq('id',item.id).eq('status','draft').eq('revision',item.revision)
        : library.insert({ title,body,kind,...format,site_id:scope.site })
      const { data,error } = await query.select('id,revision').maybeSingle()
      return error || !data ? { error:item ? conflict : 'Save not confirmed. Check the library before retrying.' } : { data }
    }
    const { action, item } = value
    const status = { approve:'approved', withdraw:'draft', archive:'archived' }[action]
    const query = library.update({ status,expected_revision:item.revision }).eq('site_id',scope.site)
      .eq('id',item.id).eq('revision',item.revision)
    if (action!=='archive') query.eq('status',action==='approve' ? 'draft' : 'approved')
    const { data,error } = await query.select('id,revision').maybeSingle()
    return error || !data ? { error:conflict } : { data }
  })
}