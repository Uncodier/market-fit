/** @jest-environment node */
import { NextRequest } from 'next/server'
import { POST as dismiss } from '@/app/api/robots/instance/artifacts/route'
import { POST as cancel } from '@/app/api/robots/instance/assistant/cancel/route'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { stopRemoteAssistantWorkflow } from '@/app/api/robots/instance/assistant/stop-remote-workflow'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
jest.mock('@/app/api/robots/instance/assistant/stop-remote-workflow', () => ({ stopRemoteAssistantWorkflow: jest.fn() }))

const parent = { id: 'instance', site_id: 'site', created_by: 'creator', user_id: 'other' }
const artifact = { id: 'artifact', instance_id: parent.id, site_id: parent.site_id, user_id: 'actor' }
const rpc = jest.fn(), from = jest.fn(), deleteIds = jest.fn()
const scope = { select: jest.fn(), eq: jest.fn(), maybeSingle: jest.fn(), single: jest.fn() }
const request = (body: unknown) => new NextRequest('https://app.example.test/', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  jest.clearAllMocks()
  const user = { id: 'actor' }
  jest.mocked(createClient).mockResolvedValue({ rpc, from, auth: {
    getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: { user, access_token: 'session' } } }),
  } })
  // Site update is allowed and both parent and artifact are visible. Only the
  // legacy instance predicate distinguishes inherited from explicit access.
  rpc.mockImplementation(async name => ({ data: name === 'user_can' }))
  scope.select.mockReturnValue(scope); scope.eq.mockReturnValue(scope)
  scope.single.mockResolvedValue({ data: parent }); scope.maybeSingle.mockResolvedValue({ data: parent })
  from.mockImplementation(table => table === 'instance_artifacts'
    ? { select: () => ({ in: async () => ({ data: [artifact] }) }) } : scope)
  jest.mocked(createServiceClient).mockResolvedValue({ from: () => ({ delete: () => ({ in: deleteIds }) }) } as never)
  deleteIds.mockResolvedValue({ error: null })
})

it('denies even the artifact author before creating a service client on a grant-only parent', async () => {
  expect((await dismiss(request({ ids: [artifact.id] }))).status).toBe(403)
  expect(scope.eq.mock.calls).toEqual([['id', artifact.instance_id], ['site_id', artifact.site_id]])
  expect(rpc).toHaveBeenCalledWith('instance_row_access', { p_site: 'site', p_user: 'other', p_created: 'creator' })
  expect(createServiceClient).not.toHaveBeenCalled()
})

it('continues to dismiss authorized artifacts for inherited users', async () => {
  rpc.mockImplementation(async name => ({ data: ['user_can','instance_row_access'].includes(name) }))
  expect((await dismiss(request({ ids: [artifact.id] }))).status).toBe(200)
  expect(deleteIds).toHaveBeenCalledWith('id', [artifact.id])
})

it.each([{ data: false }, { data: true, error: { message: 'unavailable' } }])(
  'fails closed before cancellation reads, writes or provider stop', async predicate => {
    rpc.mockImplementation(async name => name === 'instance_row_access' ? predicate : { data: true })
    expect((await cancel(request({ instance_id: parent.id, user_log_id: 'log' }))).status).toBe(403)
    expect(from.mock.calls).toEqual([['remote_instances']])
    expect(rpc).toHaveBeenCalledWith('instance_row_access', { p_site: 'site', p_user: 'other', p_created: 'creator' })
    expect(stopRemoteAssistantWorkflow).not.toHaveBeenCalled()
  },
)