import type { GroupMove } from '@/lib/collections/grouping'
import { getDemoSiteId, isRealSiteId } from '@/lib/demo-utils'
import { updateLead } from './actions'
import { LEAD_LANGUAGES } from './languages'
import { isLeadSegmentId } from './segment-scope'
import type { Lead, Segment } from './types'

export function leadGroupMoves(siteId: string, segments: readonly Segment[], refresh: () => Promise<unknown>) {
  const move = (field: 'segment_id' | 'company_id' | 'language' | 'origin',
    value: GroupMove<Lead>['getTarget'], allowClear = true): GroupMove<Lead> => {
    const getTarget = (lead: Lead) => lead.site_id === siteId ? value(lead) : undefined
    const canMove = (lead: Lead) => lead.site_id === siteId && isRealSiteId(siteId) && !getDemoSiteId() &&
      !!lead.updated_at && getTarget(lead) !== undefined
    return { getTarget, canMove, allowClear, async save(lead, target) {
      if (!canMove(lead) || (target === null && !allowClear) || getTarget(lead) === target) return
      const result = await updateLead({ id: lead.id, site_id: siteId, [field]: target }, lead.updated_at)
      if (!result.success || result.error) throw new Error('Lead was not updated')
      await refresh()
    } }
  }
  return {
    segment: move('segment_id', lead => lead.segment_id === null ? null :
      isLeadSegmentId(lead.segment_id) && segments.some(s => s.id === lead.segment_id) ? lead.segment_id : undefined),
    // A legacy embedded name is not a relation. Clearing a relation could reveal that name again.
    company: move('company_id', lead => lead.company_id === null && typeof lead.company !== 'string' && !lead.company?.name ? null :
      isLeadSegmentId(lead.company_id) && lead.companies?.name ? lead.company_id : undefined, false),
    language: move('language', lead => lead.language === null || (lead.language && Object.hasOwn(LEAD_LANGUAGES, lead.language))
      ? lead.language : undefined),
    origin: move('origin', lead => lead.raw_origin),
  }
}