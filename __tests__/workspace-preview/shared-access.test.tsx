import { act, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { wrapSupabaseClient } from '@/lib/permissions/mutation-guard'
import { notifyLocalPermissionBlock, notifyPermissionDenied } from '@/lib/permissions/notify'
import { PERMISSION_DENIED_TITLE, VERIFICATION_MESSAGES } from '@/lib/permissions/types'
import { AuthContext, type AuthContextValue } from '@/app/components/auth/auth-context'
import { WorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { PermissionProvider, usePermissions } from '@/app/context/PermissionContext'
import { ScreenAccessProvider, useScreenAccess } from '@/app/context/ScreenAccessContext'
import { getPermissionStore } from '@/lib/permissions/capabilities'
import { notifyScreenScopeChanged } from '@/lib/permissions/screen-scope-invalidation'

const siteId = 'a1000000-0000-4000-8000-000000000001'
const mockSite = { currentSite: { id: siteId }, requestScope: { actorId: 'a', siteId } }
const mockRpc = jest.fn(), mockProof = jest.fn(), mockMember = jest.fn()
jest.mock('sonner', () => ({ toast: { info: jest.fn(), error: jest.fn() } }))
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => mockSite }))
jest.mock('@/app/hooks/use-location-permission-revision', () => ({ useLocationPermissionRevision: () => {} }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: mockRpc, from: () => ({
  select() { return this }, eq() { return this }, maybeSingle: () => ({ retry: () => ({ abortSignal: mockMember }) }),
}) }) }))
function Sink() {
  const permissions = usePermissions(), access = useScreenAccess()
  return <><div data-testid="role">{permissions.capabilities?.role ?? 'none'}</div>
    <div data-testid="write">{String(permissions.can('update'))}</div>
    <div data-testid="view-only">{String(permissions.isViewOnly)}</div>
    <div data-testid="admission">{access.verifiedWorkspaceLists ? 'verified' : access.screenScopeStatus}</div>
    <button onClick={() => access.retryScreenScope()}>Recheck</button></>
}
function tree(actor = 'a') {
  return <AuthContext.Provider value={{ user: { id: actor }, isLoading: false } as AuthContextValue}>
    <WorkspaceAccessSnapshot><PermissionProvider><ScreenAccessProvider><Sink /></ScreenAccessProvider></PermissionProvider></WorkspaceAccessSnapshot>
  </AuthContext.Provider>
}
const proof = (role: string) => ({ data: { site_id: siteId, actor_id: 'a', role, blocked_screens: [], location_restricted: false }, error: null })
beforeEach(() => {
  mockRpc.mockReset().mockImplementation((name: string) => name === 'read_workspace_screen_scope'
    ? { retry: () => ({ abortSignal: mockProof }) } : { abortSignal: () => Promise.resolve({ data: { role: 'marketing' }, error: null }) })
  mockProof.mockReset().mockResolvedValue(proof('marketing'))
  mockMember.mockReset().mockResolvedValue({ data: { role: 'marketing', blocked_screens: ['leads'] }, error: null })
})
it('uses one verified read for both consumers and retires permissions on invalidation, denial and actor change', async () => {
  mockProof.mockResolvedValueOnce(proof('admin'))
  const ui = render(tree()); await screen.findByText('admin'); expect(getPermissionStore().capabilities?.update).toBe(true)
  ui.rerender(tree()); expect(mockRpc.mock.calls.map(([name]) => name)).toEqual(['read_workspace_screen_scope'])
  mockProof.mockResolvedValueOnce({ data: null, error: null }); act(() => notifyScreenScopeChanged(siteId))
  await screen.findByText('denied'); expect(screen.getByTestId('write')).toHaveTextContent('false')
  expect(screen.getByTestId('view-only')).toHaveTextContent('false')
  expect(getPermissionStore().capabilities?.role).toBe(null)
  fireEvent.click(screen.getByText('Recheck')); await screen.findByText('marketing')
  expect(screen.getByTestId('view-only')).toHaveTextContent('true')
  ui.rerender(tree('other')); expect(screen.getByTestId('role')).toHaveTextContent('none')
  expect(mockRpc).toHaveBeenCalledTimes(3)
})
it('uses capability fallback only on a missing RPC, not on a transient scope failure', async () => {
  const outage = { data: null, error: { code: '57014' }, status: 500 }
  for (let attempt = 0; attempt < 4; attempt++) mockProof.mockResolvedValueOnce(outage)
  render(tree()); await screen.findByText('unavailable', {}, { timeout: 4_000 })
  expect(screen.getByTestId('write')).toHaveTextContent('false'); expect(mockRpc).toHaveBeenCalledTimes(4)
  mockProof.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' }, status: 404 }); fireEvent.click(screen.getByText('Recheck'))
  await screen.findByText('marketing'); expect(mockRpc.mock.calls.map(([name]) => name)).toEqual([
    ...Array(5).fill('read_workspace_screen_scope'), 'get_my_site_capabilities',
  ]); expect(screen.getByTestId('admission')).toHaveTextContent('legacy')
})

it('recovers an unavailable role on reconnect without a page reload or duplicate focus checks', async () => {
  mockProof.mockResolvedValueOnce({ data: {}, error: null }).mockResolvedValue(proof('admin'))
  render(tree()); await screen.findByText('unavailable')
  expect(getPermissionStore().capabilities?.insert).toBe(false)
  act(() => {
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('focus'))
  })
  await screen.findByText('admin')
  expect(getPermissionStore().capabilities?.insert).toBe(true)
  act(() => window.dispatchEvent(new Event('focus')))
  expect(mockProof).toHaveBeenCalledTimes(2)
})

it.each(['owner', 'admin', 'marketing'])('rechecks access without replaying instance creation (%s)', async role => {
  mockProof.mockResolvedValueOnce({ data: {}, error: null }).mockResolvedValue(proof(role))
  const insert = jest.fn().mockResolvedValue({ data: { id: 'new' }, error: null })
  const client = wrapSupabaseClient({ from: (table: string) => {
    expect(table).toBe('remote_instances')
    return { insert }
  } }, {
    onLocalBlock: notifyLocalPermissionBlock, onDenied: notifyPermissionDenied,
  })
  render(tree()); await screen.findByText('unavailable')
  const create = () => client.from('remote_instances').insert({ site_id: siteId })
  expect(await create()).toMatchObject({ status: 503, error: { code: 'PERMISSION_UNVERIFIED' } })
  expect(toast.info).toHaveBeenLastCalledWith(VERIFICATION_MESSAGES.unavailable,
    expect.objectContaining({ action: expect.objectContaining({ label: 'Check access' }) }))
  const recheck = (toast.info as jest.Mock).mock.lastCall[1].action.onClick
  act(() => recheck())
  await screen.findByText(role)
  expect(insert).not.toHaveBeenCalled()
  act(() => recheck()) // Stale notification no longer owns this proof.
  expect(mockProof).toHaveBeenCalledTimes(2)
  const result = await create()
  if (role === 'marketing') {
    expect(result).toMatchObject({ status: 403, error: { code: '42501' } })
    expect(toast.error).toHaveBeenLastCalledWith(PERMISSION_DENIED_TITLE, expect.anything())
    expect(insert).not.toHaveBeenCalled()
  } else {
    expect(result.error).toBeNull()
    expect(insert).toHaveBeenCalledTimes(1)
  }
})

it('keeps legacy access pending until the capability read settles and lets a failed check retry', async () => {
  mockProof.mockResolvedValue({ data: null, error: { code: 'PGRST202' }, status: 404 })
  let finish!: (result: object) => void
  const capability = jest.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValue({ data: { role: 'marketing' }, error: null })
  mockRpc.mockImplementation(name => name === 'get_my_site_capabilities' ? { abortSignal: capability }
    : { retry: () => ({ abortSignal: mockProof }) })
  render(tree()); await act(async () => {})
  expect(capability).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId('admission')).toHaveTextContent('loading')
  await act(async () => finish({ data: null, error: { code: '57014' } }))
  expect(screen.getByTestId('admission')).toHaveTextContent('unavailable')
  fireEvent.click(screen.getByText('Recheck')); await screen.findByText('marketing')
  expect(screen.getByTestId('admission')).toHaveTextContent('legacy')
})