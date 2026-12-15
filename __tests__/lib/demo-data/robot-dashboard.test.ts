import { createDemoMockClientImpl } from '@/lib/demo-data/mock-client-impl'
import { demoRobotDashboard } from '@/lib/demo-data/robot-dashboard'

const args = { p_site_id: 'site', p_instance_ids: ['visible', 'foreign', 'visible'] }
const child = { id: 'row', instance_id: 'visible', site_id: 'site', created_at: '2026-01-01T00:00:00Z' }
const rows = {
  sites: [{ id: 'site', user_id: 'owner' }],
  remote_instances: [{ id: 'visible', site_id: 'site' }, { id: 'foreign', site_id: 'other' }],
  instance_logs: [{ ...child, log_type: 'system', message: 'Done', details: { attachments: [{ file_name: 'output' }], unused: 'not public' } }],
  assets: [
    { ...child, file_path: 'image', file_type: 'image/png' },
    { ...child, id: 'newer', created_at: '2026-02-01T00:00:00Z', file_path: 'report', file_type: 'text/plain' },
    { ...child, id: 'foreign', site_id: 'other', file_path: 'private', file_type: 'image/png' },
  ],
  instance_nodes: [{ ...child, type: 'prompt' }, { ...child, type: 'wf-condition' }],
}

describe('robot dashboard in the isolated demo client', () => {
  it('preserves the latest image, counts, order, legacy workflows and attachment preview', () => {
    const result = demoRobotDashboard(rows, 'site', 'owner', { ...args, p_include_avatar: true, p_include_nodes: true,
      p_include_counts: true, p_include_messages: true, p_include_recent_assets: true })
    expect(result.data).toHaveLength(1)
    expect(result.data?.[0]).toMatchObject({ avatar_path: 'image', node_count: 1, workflow_count: 1,
      asset_count: 2, requirement_count: 0, user_message: null,
      agent_message: { attachment_count: 1, attachment_name: 'output', message: 'Done' } })
    expect(result.data?.[0].recent_assets?.map(row => row.file_path)).toEqual(['report', 'image'])
    expect(result.data?.[0].agent_message).not.toHaveProperty('details')
    expect(demoRobotDashboard(rows, 'site', 'owner', args).data?.[0]).toMatchObject({
      node_count: null, asset_count: null, recent_assets: null, agent_message: null, avatar_path: null,
    })
  })

  it('rejects oversized batches and never returns another demo site or an anonymous result', () => {
    expect(demoRobotDashboard(rows, 'site', 'owner', { ...args, p_instance_ids: Array(51).fill('visible') }).error?.code).toBe('22023')
    expect(demoRobotDashboard(rows, 'site', undefined, args).data).toEqual([])
    expect(demoRobotDashboard(rows, 'site', 'owner', { ...args, p_site_id: 'other' }).data).toEqual([])
  })

  it('dispatches the RPC against the current seeded demo; no network or live UUIDs required', async () => {
    const client = await createDemoMockClientImpl('demo-ecom-es-456')
    const { data, error } = await client.rpc('get_robot_dashboard_summaries', {
      p_site_id: 'demo-ecom-es-456', p_instance_ids: ['remote-ecom-1'], p_include_nodes: true,
    })
    expect(error).toBeNull()
    expect(data).toEqual([expect.objectContaining({ instance_id: 'remote-ecom-1', node_count: expect.any(Number), agent_message: null })])
  })
})