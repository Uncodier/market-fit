import { createClient } from '@/lib/supabase/client'
import type { RobotDashboardArgs, RobotDashboardSummary } from '@/lib/types/database-robot-dashboard.types'

export async function readDashboardBatch(args: RobotDashboardArgs, signal: AbortSignal): Promise<RobotDashboardSummary[]> {
  const rpc = createClient().rpc('get_robot_dashboard_summaries', args)
  const read = typeof rpc.retry === 'function' ? rpc.retry(false) : rpc
  const { data, error } = await (typeof read.abortSignal === 'function' ? read.abortSignal(signal) : read)
  if (error || !Array.isArray(data)) throw new Error('Dashboard summary read failed')
  return data
}