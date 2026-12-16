import { createDemoMockClientImpl } from '@/lib/demo-data/mock-client-impl'
import { demoInstanceHistoryView } from '@/lib/demo-data/instance-history-views'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

it('projects the selected demo history without discarding the original execution detail', async () => {
  const client = await createDemoMockClientImpl('demo-saas-en-123')
  const history = await client.from('instance_log_history').select('*').eq('instance_id', 'remote-saas-1')
  const summary = history.data.find((row: { id: string }) => row.id === 'log-saas-2')
  expect(summary).toMatchObject({ details_deferred: true, tool_name: 'clearbit_enrich' })
  expect(summary).not.toHaveProperty('tool_args')
  expect((await client.from('instance_log_execution_details').select('*').eq('id', 'log-saas-2')).data[0].tool_args).toEqual({domain: 'datatech.io'})
  expect((await client.from('instance_log_history').select('*').eq('site_id', 'demo-habituall')).data).toEqual([])
})

it('applies the same file privacy marker to a reloaded demo receipt', () => {
  const instance = '11111111-1111-4111-8111-111111111111', file = '22222222-2222-4222-8222-222222222222'
  const row: InstanceLog = { id: 'test', site_id: 'demo-site', instance_id: instance, log_type: 'tool_result',
    tool_name: 'deliver_file', message: '', level: 'info', created_at: '2026-12-16T00:00:00Z',
    tool_result: { file_id: file, instance_id: instance, version: 1, archive_url: `/api/robots/instance/${instance}/cloud-files/${file}?version=1&format=zip` } }
  expect(demoInstanceHistoryView('instance_log_file_receipts', [row], 'demo-site')).toHaveLength(1)
  expect(demoInstanceHistoryView('instance_log_file_receipts', [{ ...row, details: { private_arguments: true } }], 'demo-site')).toEqual([])
})