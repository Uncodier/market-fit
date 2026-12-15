import { StrictMode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { apiClient } from '@/app/services/api-client-service'
import type { ApiResponse } from '@/app/services/api-client-response'
import { useMcpToolCatalog } from '@/app/services/use-mcp-tool-catalog'

jest.mock('@/app/services/api-client-service', () => ({ apiClient: { get: jest.fn() } }))
const get = jest.mocked(apiClient.get)
const success = (tools: unknown[]) => ({ success: true, data: { tools } })
const idle = { catalog: [], loading: false, error: null }
const pending = { ...idle, loading: true }

function deferredRead() {
  let resolve!: (value: ApiResponse<unknown>) => void
  const promise = new Promise<ApiResponse<unknown>>(done => { resolve = done })
  get.mockReturnValueOnce(promise)
  return (value: ApiResponse<unknown>) => act(async () => { resolve(value); await promise })
}

function mount(scopeKey: string, enabled = true) {
  return renderHook(props => useMcpToolCatalog(props.enabled, props.scopeKey), {
    initialProps: { scopeKey, enabled }, wrapper: StrictMode,
  })
}

beforeEach(() => get.mockReset())

test('loads on demand and shares a single read and its validated tools while the scope is in use', async () => {
  const finish = deferredRead()
  const first = mount('workspace', false)
  act(first.result.current.retry)
  expect(first.result.current).toMatchObject(idle)
  first.rerender({ enabled: true, scopeKey: '' })
  await act(async () => {})
  expect(get).not.toHaveBeenCalled()

  first.rerender({ enabled: true, scopeKey: 'workspace' })
  const second = mount('workspace')
  expect(second.result.current).toMatchObject(pending)
  await waitFor(() => expect(get).toHaveBeenCalledTimes(1))
  expect(get.mock.calls[0][0]).toBe('/api/workflows/mcp-catalog')
  first.unmount()
  const tools = [
    { name: 'legacy_tool' },
    { name: 'record', label: 'Record', actions: ['read'], relevantScreens: ['records'], screenPolicy: { screens: ['records'], siteOwnerOnly: true } },
    { name: 'deployment_environment_sync', screenPolicy: { screens: ['applicationsRepositories', 'applicationsSecrets'], adminOnly: true } },
  ]
  await finish(success(tools))
  expect(second.result.current).toMatchObject({ ...idle, catalog: tools })
  const joined = mount('workspace')
  expect(joined.result.current.catalog).toEqual(tools)
  expect(get).toHaveBeenCalledTimes(1)
  second.unmount()
  joined.rerender({ enabled: false, scopeKey: 'workspace' })
  expect(joined.result.current).toMatchObject(idle)

  get.mockResolvedValueOnce(success([]))
  joined.rerender({ enabled: true, scopeKey: 'workspace' })
  expect(joined.result.current).toMatchObject(pending)
  await waitFor(() => expect(joined.result.current).toMatchObject(idle))
  expect(get).toHaveBeenCalledTimes(2)
})

test('switching scopes hides settled data and ignores retired requests, even after returning to their key', async () => {
  get.mockResolvedValueOnce(success([{ name: 'first' }]))
  const late = deferredRead()
  const current = deferredRead()
  const view = mount('A')
  await waitFor(() => expect(view.result.current.catalog).toEqual([{ name: 'first' }]))
  view.rerender({ enabled: true, scopeKey: 'B' })
  expect(view.result.current).toMatchObject(pending)
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
  view.rerender({ enabled: false, scopeKey: 'B' })
  view.rerender({ enabled: true, scopeKey: 'B' })
  await waitFor(() => expect(get).toHaveBeenCalledTimes(3))
  await current(success([{ name: 'current' }]))
  await late(success([{ name: 'retired' }]))
  expect(view.result.current).toMatchObject({ ...idle, catalog: [{ name: 'current' }] })
})

test('exposes failures to all consumers; retry clears the error and distinguishes empty success', async () => {
  get.mockResolvedValueOnce({ success: false, error: { message: 'Unauthorized' } })
  get.mockRejectedValueOnce(new Error('Network unavailable'))
  const finish = deferredRead()
  const a = mount('shared'), b = mount('shared')
  await waitFor(() => expect(a.result.current).toMatchObject({ ...idle, error: 'Unauthorized' }))
  expect(b.result.current.error).toBe('Unauthorized')
  act(a.result.current.retry)
  expect(b.result.current).toMatchObject(pending)
  await waitFor(() => expect(b.result.current.error).toBe('Network unavailable'))
  act(() => { b.result.current.retry(); a.result.current.retry() })
  expect(a.result.current).toMatchObject(pending)
  expect(get).toHaveBeenCalledTimes(3)
  await finish(success([]))
  expect(a.result.current).toMatchObject(idle)
  expect(b.result.current).toMatchObject(idle)
})

test('ignores a newer placement key without dropping a tool or relaxing its access policy', async () => {
  get.mockResolvedValueOnce(success([{ name: 'example', relevantScreens: ['newFeature'], screenPolicy: { screens: ['catalog'] } }]))
  const view = mount('newer-api')
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  expect(view.result.current.catalog).toEqual([{ name: 'example', relevantScreens: [], screenPolicy: { screens: ['catalog'] } }])
})

const invalidPayloads = [
  {},
  { tools: [{ name: ' ' }] },
  { tools: [{ name: 'record', actions: [1] }] },
  { tools: [{ name: 'record' }, { name: 'record', screenPolicy: { screens: ['records'] } }] },
  ...[null, {}, { screens: null }, { screens: ['records', ''] }, { screens: ['unknown-screen'] },
    { screens: ['records'], adminOnly: 'true' }, { screens: ['records'], siteOwnerOnly: 0 },
    { screens: ['records'], futureRestriction: true },
  ].map(screenPolicy => ({ tools: [{ name: 'record', screenPolicy }] })),
]

test.each(invalidPayloads)('fails closed on invalid catalog metadata: %j', async data => {
  get.mockResolvedValueOnce({ success: true, data })
  const view = mount('invalid')
  await waitFor(() => expect(view.result.current).toMatchObject({ ...idle, error: expect.any(String) }))
})
