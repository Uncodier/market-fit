import { z } from 'zod'
import type { GroupMove } from '@/lib/collections/grouping'
import { getDemoSiteId, isRealSiteId } from '@/lib/demo-utils'
import { updateDeal } from './actions'
import { OPEN_DEAL_STAGES, type Deal } from './types'

export function dealCompanyMove(siteId: string, refresh: () => Promise<unknown>): GroupMove<Deal> {
  const getTarget = (deal: Deal) => {
    if (deal.site_id !== siteId) return undefined
    if (deal.company_id === null && !deal.company?.name) return null
    return deal.companies?.name && z.string().uuid().safeParse(deal.company_id).success ? deal.company_id : undefined
  }
  const canMove = (deal: Deal) => getTarget(deal) !== undefined && !!deal.updated_at && !getDemoSiteId() && isRealSiteId(siteId) &&
    deal.status === 'open' && OPEN_DEAL_STAGES.includes(deal.stage) && !deal.accepted_quotation_id && !deal.sales_order_id
  return { getTarget, canMove, async save(deal, target) {
    if (!canMove(deal) || !z.string().uuid().safeParse(target).success || target === deal.company_id) return
    const result = await updateDeal({ id: deal.id, site_id: siteId, company_id: target }, deal.updated_at)
    if (result.error || result.deal?.company_id !== target || result.deal?.id !== deal.id) throw new Error('Deal was not updated')
    await refresh()
  } }
}