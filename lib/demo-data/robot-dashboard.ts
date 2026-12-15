import { WF_LOAD_NODE_TYPES } from '@/app/components/workflows/types'
import type { RobotDashboardArgs, RobotDashboardMessage, RobotDashboardSummary } from '@/lib/types/database-robot-dashboard.types'
import { getDemoSiteRole } from './site-role'

type Child = { id: string; site_id: string; instance_id: string; created_at: string }
type Asset = Child & { name?: string; file_path: string; file_type: string }
type Log = Child & { message: string; log_type: string; details?: { attachments?: unknown } }
type DemoRows = Parameters<typeof getDemoSiteRole>[0] & {
  remote_instances?: { id: string; site_id: string }[]
  assets?: Asset[]
  instance_nodes?: Array<Child & { type: string }>
  instance_logs?: Log[]
  requirement_status?: Child[]
}

function newestFirst(a: Child, b: Child) {
  return Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id)
}

function preview(log?: Log): RobotDashboardMessage | null {
  if (!log) return null
  const attachments = Array.isArray(log.details?.attachments) ? log.details.attachments : []
  const first = attachments[0]
  const name = [first?.name, first?.file_name, first?.title].find(value => typeof value === 'string' && value)
  return { message: log.message, created_at: log.created_at, attachment_count: attachments.length, attachment_name: attachments.length === 1 ? name ?? null : null }
}

/** Only used by the isolated in-memory demo client; real sessions always call PostgreSQL. */
export function demoRobotDashboard(data: DemoRows, siteId: string, userId: string | undefined, args: Partial<RobotDashboardArgs>) {
  if (!args?.p_site_id || !Array.isArray(args.p_instance_ids) || args.p_instance_ids.length > 50 ||
      args.p_instance_ids.some(id => typeof id !== 'string' || !id)) {
    return { data: null, error: { code: '22023', message: 'Expected a site and at most 50 instance IDs.' } }
  }
  if (!getDemoSiteRole(data, siteId, userId, args.p_site_id)) return { data: [], error: null }
  const wanted = new Set(args.p_instance_ids)
  const workflowTypes: ReadonlySet<string> = new Set(WF_LOAD_NODE_TYPES)
  const rows: RobotDashboardSummary[] = (data.remote_instances ?? [])
    .filter(row => row.site_id === siteId && wanted.has(row.id))
    .map(({ id: instance_id }) => {
      const owned = (row: Child) => row.instance_id === instance_id && row.site_id === siteId
      const assets = args.p_include_counts || args.p_include_avatar || args.p_include_recent_assets
        ? (data.assets ?? []).filter(owned) : []
      if (args.p_include_avatar || args.p_include_recent_assets) assets.sort(newestFirst)
      const nodes = args.p_include_nodes ? (data.instance_nodes ?? []).filter(owned) : []
      const workflows = nodes.filter(node => workflowTypes.has(node.type)).length
      const logs = args.p_include_messages ? (data.instance_logs ?? []).filter(owned).sort(newestFirst) : []
      return {
        instance_id,
        avatar_path: args.p_include_avatar ? assets.find(asset => asset.file_type?.startsWith('image/'))?.file_path ?? null : null,
        node_count: args.p_include_nodes ? nodes.length - workflows : null,
        workflow_count: args.p_include_nodes ? workflows : null,
        asset_count: args.p_include_counts ? assets.length : null,
        requirement_count: args.p_include_counts ? (data.requirement_status ?? []).filter(owned).length : null,
        recent_assets: args.p_include_recent_assets ? assets.slice(0, 3).map(({ id, name, file_type, file_path, created_at }) => ({
          id, name: name ?? null, file_type, file_path, created_at,
        })) : null,
        user_message: preview(logs.find(log => log.log_type === 'user_action')),
        agent_message: preview(logs.find(log => ['agent_action', 'system'].includes(log.log_type))),
      }
    })
  return { data: rows, error: null }
}