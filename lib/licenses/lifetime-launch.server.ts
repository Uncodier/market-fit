import 'server-only'
import { z } from 'zod'
import { plans, stages } from '@/config/lifetime-launch.json'
import { createApiClient } from '@/lib/supabase/server-client'

export type LaunchPlan = keyof typeof plans
export const launchPlan = (plan: string): plan is LaunchPlan => Object.hasOwn(plans, plan)

export function launchOffer(plan: LaunchPlan, index: number) {
  const stage = stages[index]
  if (!stage) throw new Error('Unknown launch stage')
  const ids = z.record(z.string(), z.string().regex(/^price_[A-Za-z0-9]+$/))
    .parse(JSON.parse(process.env.STRIPE_LIFETIME_LAUNCH_PRICES || '{}'))
  const keys = stages.flatMap(s => Object.keys(plans).map(p => `${p}_${s.key}`))
  if (Object.keys(ids).length !== keys.length || keys.some(key => !Object.hasOwn(ids, key)) ||
    new Set(Object.values(ids)).size !== keys.length) throw new Error('Incomplete launch catalog')
  return { ...plans[plan], index, stage: stage.key, price: ids[`${plan}_${stage.key}`], cents: stage[plan] }
}

export async function launchStatus() {
  const { data, error } = await createApiClient().rpc('lifetime_launch_status')
  if (error) throw new Error('Launch unavailable')
  const count = z.number().int().min(0).max(2000)
  const { sold, occupied, stage } = z.object({ sold: count, occupied: count, stage: count }).parse(data)
  const current = stages[stage]
  if (stage !== stages.filter(s => sold >= s.end).length || occupied < sold || occupied > (current?.end ?? 2000)) {
    throw new Error('Inconsistent inventory')
  }
  if (current) launchOffer('founder', stage)
  return { sold, stage, total: 2000, name: current?.name ?? null, available: current ? current.end - occupied : 0,
    currency: 'usd', pricesInCents: current ? { founder: current.founder, business: current.business } : null }
}