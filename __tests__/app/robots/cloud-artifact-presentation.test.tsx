import { createRef } from 'react'
import { randomUUID } from 'node:crypto'
import { renderHook } from '@testing-library/react'
import { useBrowserPresentation } from '@/app/robots/use-browser-presentation'

jest.mock('@/app/robots/use-tenant-lookup', () => ({
  useTenantLookup: () => ({ url: '/applications/database/tenant?schema=orders&artifact=true&robotInstanceId=robot' }),
}))
jest.mock('@/app/hooks/use-iframe-url', () => ({ useIframeUrl: (_ref: unknown, url: string) => ({ displayUrl: url, iframeSrc: url }) }))
jest.mock('@/app/robots/delete-instance-artifacts', () => ({ deleteInstanceArtifacts: jest.fn() }))
jest.mock('@/app/robots/artifact-navigation-shortcut', () => ({ pinArtifactToNavigation: jest.fn() }))

it.each(['orders', 'database'])('keeps the %s artifact in sync with the resolved theme', screen => {
  const artifacts = [{ screen: 'orders', url: '/orders?view=list&theme=light#details' }]
  const input = {
    requirementStatuses: [], artifacts, artifactScreens: artifacts, currentSite: { id: 'site' },
    activeBrowserTab: { kind: 'artifact', screen }, theme: 'system',
    iframeRef: createRef<HTMLIFrameElement>(), containerRef: createRef<HTMLDivElement>(),
  } as unknown as Parameters<typeof useBrowserPresentation>[0]
  const { result, rerender } = renderHook((isDarkMode: boolean) => useBrowserPresentation({ ...input, isDarkMode }), {
    initialProps: true,
  })
  const frameUrl = () => new URL(result.current.rawActiveUrlToDisplay, window.location.origin)
  const dark = frameUrl()
  expect(dark.searchParams.getAll('theme')).toEqual(['dark'])
  expect(dark.searchParams.get('artifact')).toBe('true')
  if (screen === 'database') {
    expect(dark.pathname).toBe('/applications/database/tenant')
    expect(dark.searchParams.get('schema')).toBe('orders')
    expect(dark.searchParams.get('robotInstanceId')).toBe('robot')
    expect(dark.searchParams.has('siteId')).toBe(false)
  } else {
    expect(dark.searchParams.get('siteId')).toBe('site')
    expect(dark.searchParams.get('view')).toBe('list')
    expect(dark.hash).toBe('#details')
  }
  rerender(false)
  expect(frameUrl().searchParams.getAll('theme')).toEqual(['light'])
})

it('preserves an existing source_code artifact revision URL without iframe query decoration', () => {
  const url = `/api/robots/instance/${randomUUID()}/cloud-files/${randomUUID()}?version=2&format=zip`
  const input = {
    requirementStatuses: [], artifacts: [{ screen: 'source_code', url }], artifactScreens: [{ screen: 'source_code', url }],
    activeRobotInstance: { id: randomUUID(), site_id: randomUUID() },
    currentSite: { id: randomUUID() }, activeBrowserTab: { kind: 'artifact', screen: 'source_code' },
    setActiveBrowserTab: jest.fn(), setMobileWorkspaceTab: jest.fn(), workspaceLayout: 'split',
    mobileWorkspaceTab: 'preview', theme: 'dark', viewportSize: 'imac',
    iframeRef: createRef<HTMLIFrameElement>(), containerRef: createRef<HTMLDivElement>(), setScale: jest.fn(),
  } as unknown as Parameters<typeof useBrowserPresentation>[0]
  const { result } = renderHook(() => useBrowserPresentation(input))
  expect(result.current.activeUrlToDisplay).toBe(url)
  expect(result.current.isZipUrl).toBe(true)
})

it('opens an independently discovered file without a persisted artifact row', () => {
  const url = `/api/robots/instance/${randomUUID()}/cloud-files/${randomUUID()}?version=3&format=zip`
  const input = {
    requirementStatuses: [], artifacts: [], artifactScreens: [{ screen: 'cloud-file-test', url }],
    activeRobotInstance: { id: randomUUID(), site_id: randomUUID() },
    currentSite: { id: randomUUID() }, activeBrowserTab: { kind: 'artifact', screen: 'cloud-file-test' },
    setActiveBrowserTab: jest.fn(), setMobileWorkspaceTab: jest.fn(), workspaceLayout: 'split',
    mobileWorkspaceTab: 'artifact-cloud-file-test', theme: 'dark', viewportSize: 'imac', hasRequirementPreview: true,
    iframeRef: createRef<HTMLIFrameElement>(), containerRef: createRef<HTMLDivElement>(), setScale: jest.fn(),
  } as unknown as Parameters<typeof useBrowserPresentation>[0]
  const { result } = renderHook(() => useBrowserPresentation(input))
  expect(result.current.activeUrlToDisplay).toBe(url)
  expect(result.current.isZipUrl).toBe(true)
})

it('recognizes a cloud archive in the preview tab without a .zip extension', () => {
  const url = `/api/robots/instance/${randomUUID()}/cloud-files/${randomUUID()}?version=1&format=zip`
  const input = {
    requirementStatuses: [], artifacts: [], latestPreviewUrl: url, hasRequirementPreview: true,
    activeRobotInstance: { id: randomUUID(), site_id: randomUUID() },
    currentSite: { id: randomUUID() }, activeBrowserTab: { kind: 'preview' },
    setActiveBrowserTab: jest.fn(), setMobileWorkspaceTab: jest.fn(), workspaceLayout: 'split',
    mobileWorkspaceTab: 'preview', theme: 'dark', viewportSize: 'imac',
    iframeRef: createRef<HTMLIFrameElement>(), containerRef: createRef<HTMLDivElement>(), setScale: jest.fn(),
  } as unknown as Parameters<typeof useBrowserPresentation>[0]
  const { result } = renderHook(() => useBrowserPresentation(input))
  expect(result.current.activeUrlToDisplay).toBe(url)
  expect(result.current.isZipUrl).toBe(true)
})