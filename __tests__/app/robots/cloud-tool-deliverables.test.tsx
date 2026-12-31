import { randomUUID } from 'node:crypto'
import { act, renderHook, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { RobotDashboardScopeContext } from '@/app/context/robot-dashboard-scope'
import { cloudToolDeliverables, cloudViewerUrl, isCloudOnlyContent } from '@/app/robots/cloud-tool-deliverables'
import { useCloudToolDeliverables } from '@/app/robots/use-cloud-tool-deliverables'
import { fetchCloudToolDeliverables } from '@/app/robots/fetch-cloud-tool-deliverables'

jest.mock('@/app/robots/fetch-cloud-tool-deliverables', () => ({ fetchCloudToolDeliverables: jest.fn(async () => []) }))

beforeEach(() => jest.mocked(fetchCloudToolDeliverables).mockReset().mockResolvedValue([]))

const instanceId = randomUUID()
const siteId = randomUUID()
const fileId = randomUUID()
const path = `/api/robots/instance/${instanceId}/cloud-files/${fileId}`
const url = (version: number, format = 'zip') => `${path}?version=${version}&format=${format}`
function activity(version = 1) {
  return {
    instance_id: instanceId, site_id: siteId, tool_name: 'write_cloud_file',
    created_at: `2026-11-03T21:10:0${version}Z`,
    tool_result: { success: true, output: { ok: true, output: {
      file_id: fileId, instance_id: instanceId, version, saved: true, git_status: 'pending', name: 'animation.html',
      archive_url: url(version), download_url: url(version, 'text'),
    } } },
  }
}

it('extracts successful nested receipts without requiring a requirement or Git publication', () => {
  expect(cloudToolDeliverables([activity()], instanceId, siteId)).toEqual([
    { fileId, name: 'animation.html', version: 1, url: url(1), createdAt: activity().created_at },
  ])
})

it('retains both saved versions and deduplicates replays by file and version', () => {
  const replay = { ...activity(1), created_at: '2026-11-04T00:00:00Z' }
  expect(cloudToolDeliverables([activity(2), activity(1), replay, activity(2)], instanceId, siteId))
    .toEqual([
      { fileId, name: 'animation.html', version: 1, url: url(1), createdAt: replay.created_at },
      { fileId, name: 'animation.html', version: 2, url: url(2), createdAt: activity(2).created_at },
    ])
})

it('accepts a validated live receipt without retaining the tool response', () => {
  const { tool_result, ...row } = dispatchedActivity(2)
  const receipt = tool_result.output.result.output
  const summary = { ...row, file_receipt: { instance_id: instanceId, file_id: fileId, version: 2, name: receipt.name, archive_url: url(2) } }
  expect(cloudToolDeliverables([summary], instanceId, siteId)).toEqual([
    { fileId, version: 2, name: receipt.name, url: url(2), createdAt: summary.created_at },
  ])
  expect(cloudToolDeliverables([{ ...summary, file_receipt: { ...summary.file_receipt, instance_id: randomUUID() } }], instanceId, siteId)).toEqual([])
})

function dispatchedActivity(version = 1, name = 'deliver_file') {
  const log = activity(version)
  return { ...log, tool_name: 'tools', tool_result: {
    success: true, error: null, output: { name, success: true, result: log.tool_result.output },
  } }
}

it.each(['deliver_file', 'write_cloud_file'])('accepts direct and dispatched %s receipts', name => {
  expect(cloudToolDeliverables([{ ...activity(), tool_name: name }, dispatchedActivity(2, name)], instanceId, siteId))
    .toEqual([
      { fileId, name: 'animation.html', version: 2, url: url(2), createdAt: activity(2).created_at },
      { fileId, name: 'animation.html', version: 1, url: url(1), createdAt: activity(1).created_at },
    ])
})

it('rejects unidentified dispatch, lookup metadata, unrelated tools and failed dispatch receipts', () => {
  const log = dispatchedActivity()
  expect(cloudToolDeliverables([
    { ...activity(), tool_name: 'tools' },
    dispatchedActivity(1, 'read_cloud_file'),
    { ...log, tool_result: { success: false, output: log.tool_result.output } },
    { ...log, tool_result: { output: { name: 'deliver_file', parameters: activity().tool_result } } },
    { ...activity(), tool_name: 'deliver_file', tool_result: { ...activity().tool_result.output.output, saved: false } },
    { ...log, site_id: randomUUID() },
  ], instanceId, siteId)).toEqual([])
})

it('rejects failed, conflicting, foreign, forged and argument-only receipts', () => {
  const valid = activity()
  const receipt = valid.tool_result.output.output
  const invalid = [
    { ...valid, site_id: randomUUID() },
    { ...valid, instance_id: randomUUID() },
    { ...valid, tool_name: 'read_cloud_file' },
    { ...valid, tool_result: { success: false, output: receipt } },
    { ...valid, tool_result: { ...receipt, state: 'conflict' } },
    { ...valid, tool_result: { ...receipt, instance_id: randomUUID() } },
    { ...valid, tool_result: { ...receipt, file_id: randomUUID() } },
    { ...valid, tool_result: { ...receipt, version: 2 } },
    { ...valid, tool_result: { ...receipt, archive_url: `https://evil.example.test${url(1)}`, download_url: null } },
    { ...valid, tool_result: { content: receipt }, tool_args: receipt },
  ]
  expect(cloudToolDeliverables(invalid, instanceId, siteId)).toEqual([])
})

it('converts only strict private revision URLs to the authenticated archive path', () => {
  expect(cloudViewerUrl(url(2, 'text'))).toBe(url(2))
  expect(cloudViewerUrl(url(2))).toBe(url(2))
  expect(cloudViewerUrl(`${url(2)}&url=x`)).toBeNull()
  expect(cloudViewerUrl(`https://evil.example.test${url(2)}`)).toBeNull()
})

it('does not infer application capabilities from cloud files', () => {
  expect(isCloudOnlyContent(url(1), url(1))).toBe(true)
  expect(isCloudOnlyContent(url(1), null)).toBe(true)
  expect(isCloudOnlyContent(null, url(1, 'text'))).toBe(true)
  expect(isCloudOnlyContent('https://app.example.test', url(1))).toBe(false)
  expect(isCloudOnlyContent(null, null)).toBe(false)
})

it('merges background files with live receipts, preserves files outside the log window and resets scope', async () => {
  const olderFile = { fileId: randomUUID(), version: 1, url: 'history', createdAt: '2026-01-01' }
  jest.mocked(fetchCloudToolDeliverables).mockResolvedValueOnce([olderFile])
  const fetcher = jest.fn()
  const cache = new Map()
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SWRConfig value={{ provider: () => cache, fetcher }}><RobotDashboardScopeContext.Provider value={{siteId, actorId: 'viewer', revision: 1}}>
      {children}</RobotDashboardScopeContext.Provider></SWRConfig>
  )
  const view = renderHook(({ id }) => useCloudToolDeliverables(id, siteId), { wrapper, initialProps: { id: instanceId } })
  expect(view.result.current.files).toEqual([])
  await waitFor(() => expect(view.result.current.files).toEqual([olderFile]))
  const previousObserver = view.result.current.observeLogs
  act(() => previousObserver([activity()]))
  expect(view.result.current.files[0]?.url).toBe(url(1))
  act(() => view.result.current.observeLogs([dispatchedActivity(2)]))
  expect(view.result.current.files[0]?.url).toBe(url(2))
  act(() => view.result.current.observeLogs([]))
  expect(view.result.current.files.map(file => file.url)).toEqual([url(2), url(1), olderFile.url])
  expect(fetchCloudToolDeliverables).toHaveBeenCalledTimes(1)
  view.rerender({ id: randomUUID() })
  act(() => previousObserver([activity(3)]))
  expect(view.result.current.files).toEqual([])
  await act(async () => { await Promise.resolve() })
  expect(fetcher).not.toHaveBeenCalled()
})

it('defers discovery until history arrives, including after a switch, and loads full revisions only on demand', async () => {
  const cache = new Map()
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SWRConfig value={{ provider: () => cache }}><RobotDashboardScopeContext.Provider value={{ siteId, actorId: 'viewer', revision: 1 }}>
      {children}</RobotDashboardScopeContext.Provider></SWRConfig>
  )
  const view = renderHook(({ id, full }) => useCloudToolDeliverables(id, siteId, full ? 'full' : 'discover'),
    { wrapper, initialProps: { id: instanceId, full: false } })
  expect(fetchCloudToolDeliverables).not.toHaveBeenCalled()
  await act(async () => view.result.current.observeLogs([]))
  expect(fetchCloudToolDeliverables).toHaveBeenCalledWith(instanceId, siteId, true)
  view.rerender({ id: instanceId, full: true })
  await waitFor(() => expect(fetchCloudToolDeliverables).toHaveBeenCalledWith(instanceId, siteId, false))
  view.rerender({ id: randomUUID(), full: false })
  expect(fetchCloudToolDeliverables).toHaveBeenCalledTimes(2)
})

it('does not query without both instance and site scope', () => {
  renderHook(() => useCloudToolDeliverables(instanceId, null))
  expect(fetchCloudToolDeliverables).not.toHaveBeenCalled()
})