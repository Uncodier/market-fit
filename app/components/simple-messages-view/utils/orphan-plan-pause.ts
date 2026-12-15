import type { InstancePlan } from '../types'

export function orphanPlanPause(plan?: InstancePlan) {
  if (plan?.status !== 'paused' || !plan.metadata?.orphan_plan_action_id) return null
  const reason = plan.completion_reason
  const needsReview = reason === 'reconciliation_required' || (Array.isArray(plan.steps) &&
    plan.steps.some(step => step?.result?.assistant_execution?.state === 'running'))
  if (needsReview) return { needsReview, message: 'Plan paused: the last operation could not be confirmed and was not retried.' }
  if (reason === 'insufficient_credits') return { needsReview, message: 'Plan paused: not enough credits. Add credits before resuming.' }
  if (reason === 'interrupted') return { needsReview, message: 'Plan paused: unattended execution was interrupted.' }
  return null
}