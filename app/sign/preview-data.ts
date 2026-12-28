import 'server-only'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { CURRENT_SITE_COOKIE } from '@/lib/auth/current-site-cookie'
import { availableDemos, isKnownDemoSite } from '@/lib/demo-data/registry'
import { createClient } from '@/lib/supabase/server'
import { readContract } from '@/app/contracts/actions'
import { previewOutput } from '@/app/contracts/preview-output'
import { partiesFor } from '@/app/contracts/signing/signature-layout'
import type { ContractDetail } from '@/app/contracts/model'

// This route has no workspace shell. A contract ID and the selected site cookie
// identify a record, never a permission or an invitation.
export async function loadPreview(id:unknown,revision:unknown) {
  if (typeof id!=='string' || typeof revision!=='string' || !/^[1-9]\d{0,9}$/.test(revision)) return null
  try {
    const jar=await cookies()
    const cookie=jar.get('market_fit_demo_site_id')?.value
    // A direct sample link can only resolve a local fixture, never a live ID.
    const demo=cookie ?? availableDemos.find(site=>id.startsWith(`${site.id}-`))?.id
    let row:ContractDetail|undefined
    if (demo!==undefined) {
      if (!isKnownDemoSite(demo) || !id.startsWith(`${demo}-`)) return null
      const {demoContracts}=await import('@/app/contracts/demo')
      row=(await demoContracts(demo)).find(sample=>sample.id===id)
    } else {
      const site=jar.get(CURRENT_SITE_COOKIE)?.value
      if (!site || !z.string().uuid().safeParse(site).success || !z.string().uuid().safeParse(id).success) return null
      const db=await createClient(true)
      const {data:{user},error}=await db.auth.getUser()
      if (error || !user || user.is_anonymous) return null
      row=(await readContract({site,actor:user.id},id)).data
    }
    if (!row || row.id!==id || row.revision!==Number(revision) || row.progress) return null
    // Only project display data. Never pass the workspace record, related CRM
    // profiles, financial history or any signing credential to this client.
    return {
      id:row.id,title:row.title,revision:row.revision,status:row.status,demo:demo!==undefined,
      back:demo && !cookie ? `/demo?client=${demo}&page=/contracts/${row.id}` : `/contracts/${row.id}`,
      signedCount:demo ? row.signedCount ?? 0 : 0,output:previewOutput(row),
      parties:partiesFor(row.recipients,row.signing_layout).map(({name,role,fields})=>({name,role,fields})),
    }
  } catch {return null}
}

export type PreviewData=NonNullable<Awaited<ReturnType<typeof loadPreview>>>