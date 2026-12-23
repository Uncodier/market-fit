import { useEffect, useState } from 'react'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import { employerDomain } from './business'

export type LeadTarget = {
  key: string
  place?: string
  person?: string
  linked?: string
  name?: string
  company?: string
  domain?: string
  organization?: string
}

export function companyDomain(value?: string) {
  if (typeof value !== 'string' || !value) return
  return employerDomain(value.includes('://') ? value : `https://${value}`)
}

const bucket = z.object({
  idx: z.number().int().nonnegative(), kind: z.enum(['person', 'business', 'contact']),
  status: z.enum(['new', 'contacted', 'qualified', 'cold', 'converted', 'lost', 'not_qualified']),
  amount: z.number().int().positive(), lead: z.string().uuid().nullable(),
})
type Bucket = z.infer<typeof bucket>
export type LeadSummary = Record<Bucket['kind'], Bucket[]>
type Snapshot = { siteId: string; targets: LeadTarget[]; rows: Map<string, LeadSummary> | null }

export function useFinderLeadSummaries(siteId: string | undefined, targets: LeadTarget[], saving = false) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!siteId || !targets.length || saving) return
    let active = true
    async function read(site: string) {
      try {
        const client = createClient()
        const { data, error } = await client.rpc('finder_lead_summaries', {
          p_site_id: site,
          p_targets: targets.map(({ place, person, linked, name, company, domain, organization }) =>
            ({ place, person, linked, name, company, domain, organization })),
        })
        if (!active) return
        if (error) throw error
        const rows = new Map<string, LeadSummary>()
        for (const entry of z.array(bucket).parse(data)) {
          const key = targets[entry.idx].key
          const summary: LeadSummary = rows.get(key) ?? { person: [], business: [], contact: [] }
          summary[entry.kind].push(entry)
          rows.set(key, summary)
        }
        setSnapshot({ siteId: site, targets, rows })
      } catch {
        if (active) setSnapshot({ siteId: site, targets, rows: null })
      }
    }
    void read(siteId)
    return () => { active = false }
  }, [siteId, targets, saving, revision])
  const rows = snapshot && snapshot.siteId === siteId && snapshot.targets === targets ? snapshot.rows : undefined
  return { rows, failed: rows === null, retry: () => setRevision(previous => previous + 1) }
}