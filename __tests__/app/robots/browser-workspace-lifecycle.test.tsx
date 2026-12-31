import { StrictMode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { useBrowserWorkspace } from '@/app/robots/use-browser-workspace'
import { useRequirementStatus } from '@/app/components/simple-messages-view/hooks/useRequirementStatus'
import { useInstanceArtifacts } from '@/app/components/simple-messages-view/hooks/useInstanceArtifacts'
import { useCloudToolDeliverables } from '@/app/robots/use-cloud-tool-deliverables'
import type { InstanceArtifact } from '@/app/components/simple-messages-view/types'
import { instanceWorkspaceStorageKey, saveInstanceWorkspaceState } from '@/app/robots/instance-workspace-state'

jest.mock('@/app/components/simple-messages-view/hooks/useRequirementStatus', () => ({ useRequirementStatus: jest.fn() }))
jest.mock('@/app/components/simple-messages-view/hooks/useInstanceArtifacts', () => ({ useInstanceArtifacts: jest.fn() }))
jest.mock('@/app/robots/use-cloud-tool-deliverables', () => ({ useCloudToolDeliverables: jest.fn() }))

type Input = Parameters<typeof useBrowserWorkspace>[0]
function input(id: string | null = 'a', site = 'site-a', query = ''): Input {
  return {
    activeRobotInstance: id ? { id, site_id: site, status: 'running' } : null,
    currentSite: { id: site }, searchParams: new URLSearchParams(query),
  } as unknown as Input
}
function artifact(screen: string, id = screen, time = 1, instance = 'a', site = 'site-a'): InstanceArtifact {
  return {
    id, screen, instance_id: instance, site_id: site, url: `https://example.com/${id}`,
    created_at: new Date(time * 1000).toISOString(), should_reload: false,
    user_id: null, title: null, description: null, context: {},
  }
}
const readStatus = jest.mocked(useRequirementStatus)
const readArtifacts = jest.mocked(useInstanceArtifacts)
const refetchArtifacts = jest.fn()
const removeArtifactLocally = jest.fn()
let artifacts: InstanceArtifact[]
let artifactsLoading: boolean
let previewKnown: boolean
let statuses: Array<{ instance_id: string; site_id: string; preview_url?: string; source_code?: string }>

beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
  artifacts = []
  artifactsLoading = false
  previewKnown = false
  statuses = []
  jest.mocked(useCloudToolDeliverables).mockReturnValue({ files: [], observeLogs: jest.fn(), pending: false })
  readArtifacts.mockImplementation(() => ({ artifacts, isLoading: artifactsLoading, refetchArtifacts, removeArtifactLocally }))
  readStatus.mockImplementation(() => ({ requirementStatuses: statuses, isLoading: !previewKnown, isValidating: !previewKnown, loadStatuses: jest.fn() }))
})

describe('Robots browser workspace render lifecycle', () => {
  it('keeps a saved file tab while receipts load and only discovers on normal chat entry', () => {
    const tab = { kind: 'artifact' as const, screen: 'cloud-file-old' }
    saveInstanceWorkspaceState('a', { activeBrowserTab: tab, layout: 'split' })
    artifacts = [artifact('orders')]
    previewKnown = true
    jest.mocked(useCloudToolDeliverables).mockReturnValue({ files: [], observeLogs: jest.fn(), pending: true })
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    expect(useCloudToolDeliverables).toHaveBeenLastCalledWith('a', 'site-a', 'full')
    expect(view.result.current.activeBrowserTab).toEqual(tab)
    view.rerender(input('b'))
    expect(useCloudToolDeliverables).toHaveBeenLastCalledWith('b', 'site-a', 'discover')
  })

  it('keeps independently discovered file screens available across workspace updates', () => {
    jest.mocked(useCloudToolDeliverables).mockReturnValue({ files: [
      { fileId: 'first', version: 2, url: 'first-url', createdAt: '2026-11-03T21:10:00Z' },
      { fileId: 'second', version: 1, url: 'second-url', createdAt: '2026-11-02T21:10:00Z' },
    ], observeLogs: jest.fn(), pending: false })
    previewKnown = true
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    expect(view.result.current.artifactScreens.map(file => file.screen)).toEqual(['cloud-file-first', 'cloud-file-second'])
    expect(view.result.current.artifacts).toEqual([])
    act(() => view.result.current.setActiveBrowserTab({ kind: 'artifact', screen: 'cloud-file-second' }))
    statuses = [{ instance_id: 'a', site_id: 'site-a', preview_url: 'https://example.com/preview' }]
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'artifact', screen: 'cloud-file-second' })
  })

  it('shows a cloud tool receipt without a requirement and preserves a real deployment preview', () => {
    const url = '/api/robots/instance/12345678-1234-1234-1234-123456789012/cloud-files/12345678-1234-1234-1234-123456789013?version=2&format=zip'
    jest.mocked(useCloudToolDeliverables).mockReturnValue({ files: [
      { fileId: 'file', version: 2, url, createdAt: '2026-11-03T21:10:00Z' },
    ], observeLogs: jest.fn(), pending: false })
    previewKnown = true
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    expect(view.result.current.latestPreviewUrl).toBe(url)
    expect(view.result.current.latestSourceCodeUrl).toBe(url)
    statuses = [{ instance_id: 'a', site_id: 'site-a', preview_url: 'https://example.com/preview' }]
    view.rerender(input())
    expect(view.result.current.latestPreviewUrl).toBe('https://example.com/preview')
    expect(view.result.current.latestSourceCodeUrl).toBe(url)
  })

  it('opens cloud text revisions from requirement status in the existing archive viewer', () => {
    const path = '/api/robots/instance/12345678-1234-1234-1234-123456789012/cloud-files/12345678-1234-1234-1234-123456789013?version=2&format='
    statuses = [{ instance_id: 'a', site_id: 'site-a', source_code: `${path}text` }]
    previewKnown = true
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    expect(view.result.current.latestPreviewUrl).toBe(`${path}zip`)
    expect(view.result.current.latestSourceCodeUrl).toBe(`${path}zip`)
  })

  it('mounts with fresh empty read arrays in StrictMode without a render loop', () => {
    readArtifacts.mockImplementation(() => ({ artifacts: [], isLoading: true, refetchArtifacts, removeArtifactLocally }))
    readStatus.mockImplementation(() => ({ requirementStatuses: [], isLoading: true, isValidating: true, loadStatuses: jest.fn() }))
    const view = renderHook(useBrowserWorkspace, { initialProps: input(), wrapper: StrictMode })
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'preview' })
    view.rerender(input())
    expect(readArtifacts.mock.calls.length).toBeLessThan(12)
    expect(view.result.current.artifactReloadCounter).toBe(0)
  })

  it('restores saved layout and tab before loading and does not overwrite them with defaults', () => {
    const saved = { activeBrowserTab: { kind: 'artifact' as const, screen: 'orders' }, layout: 'chat' as const }
    saveInstanceWorkspaceState('a', saved)
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    expect(view.result.current.activeBrowserTab).toEqual(saved.activeBrowserTab)
    expect(view.result.current.workspaceLayout).toBe('chat')
    expect(JSON.parse(localStorage.getItem(instanceWorkspaceStorageKey('a'))!)).toEqual(saved)
    artifactsLoading = true
    view.rerender(input())
    artifacts = [artifact('catalog'), artifact('orders', 'older', 0)]
    artifactsLoading = false
    previewKnown = true
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual(saved.activeBrowserTab)
    expect(view.result.current.mobileWorkspaceTab).toBe('agent')
    expect(view.result.current.refetchArtifacts).toBe(refetchArtifacts)
    expect(view.result.current.removeArtifactLocally).toBe(removeArtifactLocally)
  })

  it.each(['code', 'source_code', 'source'])('gives %s URL selection priority over saved workspace', screen => {
    saveInstanceWorkspaceState('a', { activeBrowserTab: { kind: 'artifact', screen: 'orders' }, layout: 'chat' })
    statuses = [{ instance_id: 'a', site_id: 'site-a', source_code: 'https://example.com/source.zip' }]
    previewKnown = true
    artifacts = [artifact('orders')]
    const view = renderHook(useBrowserWorkspace, { initialProps: input('a', 'site-a', `artifact=true&screen=${screen}`) })
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'source' })
    expect(view.result.current.mobileWorkspaceTab).toBe('source')
    expect(view.result.current.workspaceLayout).toBe('split')
    act(() => view.result.current.setActiveBrowserTab({ kind: 'preview' }))
    view.rerender(input('a', 'site-a', 'tab=source'))
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'preview' })
  })

  it('retains saved source/database choices on initial artifacts with a requirement preview', () => {
    statuses = [{ instance_id: 'a', site_id: 'site-a', preview_url: 'https://example.com/preview' }]
    previewKnown = true
    artifacts = [artifact('orders')]
    saveInstanceWorkspaceState('a', { activeBrowserTab: { kind: 'artifact', screen: 'database' }, layout: 'preview' })
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'artifact', screen: 'database' })
    expect(view.result.current.workspaceLayout).toBe('preview')
    expect(view.result.current.latestPreviewUrl).toBe('https://example.com/preview')
  })

  it('waits for preview status before initial artifact fallback and retains delayed source selection', () => {
    artifacts = [artifact('orders')]
    const view = renderHook(useBrowserWorkspace, { initialProps: input('a', 'site-a', 'tab=source') })
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'source' })
    statuses = [{ instance_id: 'a', site_id: 'site-a', source_code: 'https://example.com/source.zip' }]
    previewKnown = true
    view.rerender(input('a', 'site-a', 'tab=source'))
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'source' })
    expect(view.result.current.artifactReloadCounter).toBe(0)
  })

  it('falls back from an unavailable saved artifact after a settled load', () => {
    saveInstanceWorkspaceState('a', { activeBrowserTab: { kind: 'artifact', screen: 'removed' }, layout: 'chat' })
    artifactsLoading = true
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    artifactsLoading = false
    previewKnown = true
    artifacts = [artifact('orders')]
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'artifact', screen: 'orders' })
    expect(view.result.current.workspaceLayout).toBe('chat')
    artifacts = []
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'preview' })
  })

  it('selects a newly published artifact without remounting it on visibility refetches', () => {
    previewKnown = true
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    artifacts = [{ ...artifact('leads'), url: '/leads?segment_id=fixture&artifact=true', should_reload: true }]
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'artifact', screen: 'leads' })
    expect(view.result.current.mobileWorkspaceTab).toBe('artifact-leads')
    expect(view.result.current.artifactReloadCounter).toBe(1)
    for (let read = 0; read < 3; read++) {
      artifactsLoading = true
      view.rerender(input())
      artifacts = artifacts.map(row => ({ ...row }))
      artifactsLoading = false
      view.rerender(input())
      expect(view.result.current.artifactReloadCounter).toBe(1)
    }
    // A new publication for the same screen and URL can still request a reload.
    artifactsLoading = true
    artifacts = [{ ...artifacts[0], id: 'second', created_at: new Date(2000).toISOString() }]
    view.rerender(input())
    artifactsLoading = false
    view.rerender(input())
    expect(view.result.current.artifactReloadCounter).toBe(2)
    act(() => {
      view.result.current.setWorkspaceLayout('chat')
      view.result.current.setMobileWorkspaceTab('agent')
    })
    view.rerender(input())
    expect(view.result.current.artifactReloadCounter).toBe(2)
  })

  it('preserves explicit user choices until a genuinely newer artifact arrives', () => {
    previewKnown = true
    statuses = [{ instance_id: 'a', site_id: 'site-a', preview_url: 'https://example.com/preview' }]
    artifacts = [artifact('orders')]
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    act(() => view.result.current.setActiveBrowserTab({ kind: 'source' }))
    artifacts = [...artifacts]
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'source' })
    artifacts = [{ ...artifact('catalog', 'new', 2), should_reload: true }, ...artifacts]
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'artifact', screen: 'catalog' })
    expect(view.result.current.artifactReloadCounter).toBe(1)
    act(() => view.result.current.setActiveBrowserTab({ kind: 'source' }))
    view.rerender(input())
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'source' })
    expect(view.result.current.artifactReloadCounter).toBe(1)
  })

  it('isolates instance and site changes, ignores old read rows and stale event setters, and restores return visits', () => {
    previewKnown = true
    artifacts = [artifact('orders')]
    const view = renderHook(useBrowserWorkspace, { initialProps: input() })
    act(() => view.result.current.setWorkspaceLayout('chat'))
    const oldSetter = view.result.current.setActiveBrowserTab
    saveInstanceWorkspaceState('b', { activeBrowserTab: { kind: 'source' }, layout: 'preview' })
    view.rerender(input('b'))
    expect(view.result.current.artifacts).toEqual([])
    expect(view.result.current.latestPreviewUrl).toBeNull()
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'source' })
    expect(view.result.current.workspaceLayout).toBe('preview')
    act(() => oldSetter({ kind: 'artifact', screen: 'orders' }))
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'source' })
    view.rerender(input('a'))
    expect(view.result.current.workspaceLayout).toBe('chat')
    expect(view.result.current.activeBrowserTab).toEqual({ kind: 'artifact', screen: 'orders' })
    view.rerender({ ...input(), currentSite: { id: 'site-b' } } as Input)
    expect(view.result.current.artifacts).toEqual([])
    expect(view.result.current.workspaceLayout).toBe('split')
    expect(readArtifacts.mock.calls.at(-1)?.[0]).toEqual({ instanceId: undefined })
    expect(readStatus.mock.calls.at(-1)?.[0]).toBeNull()
    view.rerender(input(null, 'site-b'))
    expect(view.result.current.artifactReloadCounter).toBe(0)
  })
})