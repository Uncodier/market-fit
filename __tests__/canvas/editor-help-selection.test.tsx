import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { usePathname, useSearchParams } from 'next/navigation'
import { CanvasEditorScreen } from '@/app/canvas/CanvasEditorScreen'
import { WorkspaceWithAssistant } from '@/app/components/screen-assistant/WorkspaceWithAssistant'
import { HelpButton } from '@/app/components/ui/help-button'
import { ScreenAccessProvider } from '@/app/context/ScreenAccessContext'
import type { CanvasSnapshot } from '@/lib/canvas/contracts'
import { createCanvasStarter } from '@/lib/canvas/starter'
import { parseWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'

const actor = '10000000-0000-4000-8000-000000000001', site = '10000000-0000-4000-8000-000000000002'
const canvasId = '10000000-0000-4000-8000-000000000003', version = 4
const html = createCanvasStarter({ title: 'Private composition' })
const snapshot: CanvasSnapshot = { id: canvasId, version, head_version: 5, html, bytes: html.length, title: 'Private composition',
  sha256: '0'.repeat(64), runtime_version: '1', width: 1920, height: 1080, duration_ms: 5000, archived_at: null,
  permissions: { edit: false, restore: false, create: false, delete: false } }
const mockScope = { actor, siteId: site, retry: jest.fn(), read: parseWorkspaceScreenScope({ actor_id: actor, site_id: site,
  role: 'marketing', blocked_screens: [], location_restricted: false, canvas_features: { editor: true, assistant: true, media: false },
}, actor, site) }
const mockTransport = { getCanvas: jest.fn() }
jest.mock('@/lib/canvas/transport/use-canvas-transport', () => ({ useCanvasTransport: () => mockTransport }))
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => ({ currentSite: { id: mockScope.siteId } }) }))
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => mockScope }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => null }))
// Keep the real lazy page/editor handle, timeline, selection and assistant. No media, frame or service I/O.
jest.mock('next/dynamic', () => ({ __esModule: true, default: (load: () => Promise<React.ComponentType>) => {
  const React = jest.requireActual<typeof import('react')>('react')
  const Editor = React.lazy(async () => ({ default: await load() }))
  return (props: object) => <React.Suspense fallback={null}><Editor {...props} /></React.Suspense>
} }))
jest.mock('@/app/components/canvas/CanvasMediaBin', () => ({ CanvasMediaBin: () => null }))
jest.mock('@/app/components/canvas/CanvasFrame', () => ({ CanvasFrame: () => null }))

test('workspace Help routes a pinned timeline selection to a private read-only turn after the revision check', async () => {
  Object.assign(globalThis, { TextEncoder })
  if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID })
  sessionStorage.clear()
  jest.mocked(usePathname).mockReturnValue(`/canvas/${canvasId}`)
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(`version=${version}`) as ReturnType<typeof useSearchParams>)
  const load = Promise.withResolvers<CanvasSnapshot>(), verify = Promise.withResolvers<CanvasSnapshot>()
  mockTransport.getCanvas.mockReturnValueOnce(load.promise).mockReturnValueOnce(verify.promise)
  // Stop at the outgoing HTTP boundary; never attempt to execute an assistant turn.
  jest.mocked(fetch).mockRejectedValueOnce(new Error('Offline fixture'))
  render(<ScreenAccessProvider><WorkspaceWithAssistant sidebarWidth={0} topbar={<HelpButton />}>
    <CanvasEditorScreen canvasId={canvasId} version={version} />
  </WorkspaceWithAssistant></ScreenAccessProvider>)
  const help = screen.getByRole('button', { name: 'Help' })
  fireEvent.click(help)
  expect(screen.getByRole('heading', { name: 'Help with Canvas editor' })).toBeVisible()
  expect(screen.queryByTitle('Robots conversation')).toBeNull()

  await act(async () => { load.resolve(snapshot) })
  fireEvent.click(await screen.findByRole('button', { name: 'Clip: Headline' }))
  fireEvent.change(screen.getByLabelText('Playhead (ms)'), { target: { value: '1250' } })
  fireEvent.click(help)
  expect(await screen.findByRole('button', { name: 'Using selection: Headline · 00:01.250' })).toBeVisible()
  const message = 'Describe this layer'
  fireEvent.change(screen.getByRole('textbox', { name: 'Message to Robots' }), { target: { value: message } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(mockTransport.getCanvas).toHaveBeenCalledTimes(2))
  expect(mockTransport.getCanvas).toHaveBeenLastCalledWith(canvasId, version)
  expect(fetch).not.toHaveBeenCalled()

  await act(async () => { verify.resolve(snapshot) })
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  const [[url, init]] = jest.mocked(fetch).mock.calls
  expect(url).toBe('/api/robots/instance/assistant')
  expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: {
    'x-canvas-expected-actor': actor, 'x-canvas-expected-site': site,
  } })
  expect(JSON.parse(String(init?.body))).toEqual({ site_id: site, request_id: expect.any(String), message, screen_read_only: true,
    screen_context: { schema_version: 1, screen_key: 'canvases', resource: { kind: 'canvas', id: canvasId, version },
      selection: [{ kind: 'layer', id: 'headline' }], view: { mode: 'design', playhead_ms: 1250 } },
  })
  expect(screen.queryByTitle('Robots conversation')).toBeNull()
}, 15_000)