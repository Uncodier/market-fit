/** @jest-environment node */
import { NextRequest } from 'next/server'
import { POST as accept } from '@/app/api/conversations/accept-all-pending/route'
import { POST as reject } from '@/app/api/conversations/reject-all-pending/route'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { acquireOperationLease } from '@/lib/redis/operation-lease'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
jest.mock('@/lib/redis/operation-lease', () => ({ acquireOperationLease: jest.fn() }))
const siteId = '00000000-0000-4000-8000-000000000001'
const selectedConversationId = '00000000-0000-4000-8000-000000000002'
const request = (body = JSON.stringify({ siteId })) => new NextRequest('http://localhost:3000', { method: 'POST', body })

function setup(authorized = true, hasAccess = true) {
  const release = jest.fn()
  const rpc = jest.fn()
  const access = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: hasAccess ? { id: siteId } : null, error: null }) }
  const from = jest.fn().mockReturnValue(access)
  jest.mocked(createClient).mockResolvedValue({ from, rpc, auth: {
    getUser: () => ({ data: { user: authorized ? { id: 'actor' } : null } }),
  } } as never)
  jest.mocked(acquireOperationLease).mockResolvedValue({ release } as never)
  return { rpc, from, access, release }
}

beforeEach(() => jest.clearAllMocks())

describe.each([['accept', accept], ['reject', reject]] as const)('bulk %s route', (action, post) => {
  it('authorizes the requested site, then makes just one user-scoped mutation even for a multi-page result', async () => {
    const { rpc, from, access, release } = setup()
    const result = action === 'accept' ? { updatedCount: 2650 } : {
      deletedMessages: 2650, deletedConversations: 1300, selectedConversationDeleted: true,
    }
    // Do not accidentally forward a row/ID array if the RPC gains more fields.
    rpc.mockResolvedValue({ data: { ...result, conversationIds: [selectedConversationId] }, error: null })
    const response = await post(request(JSON.stringify({ siteId, selectedConversationId })))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, ...result })
    expect(from.mock.calls).toEqual([['sites']])
    expect(access.eq).toHaveBeenCalledWith('id', siteId)
    expect(acquireOperationLease).toHaveBeenCalledWith('moderate-pending-conversations', siteId, 60_000)
    expect(rpc.mock.calls).toEqual([['moderate_pending_conversations', {
      p_site_id: siteId, p_action: action, p_selected_conversation_id: selectedConversationId,
    }]])
    expect(createServiceClient).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it.each([[false, false, 401], [true, false, 403]] as const)('denies session=%s siteAccess=%s before moderation', async (session, access, status) => {
    const { rpc } = setup(session, access)
    expect((await post(request())).status).toBe(status)
    expect(acquireOperationLease).not.toHaveBeenCalled()
    expect(createServiceClient).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each([['{', 400], [JSON.stringify({ siteId: 'bad-id' }), 400],
    [JSON.stringify({ siteId, selectedConversationId: 'bad-id' }), 400], [' '.repeat(8193), 413]] as const)(
    'validates body %# before leasing or writing', async (body, status) => {
      const { rpc } = setup()
      expect((await post(request(body))).status).toBe(status)
      expect(acquireOperationLease).not.toHaveBeenCalled()
      expect(rpc).not.toHaveBeenCalled()
    })

  it('does not write when moderation is already in progress', async () => {
    const { rpc } = setup()
    jest.mocked(acquireOperationLease).mockResolvedValueOnce(null)
    const response = await post(request())
    expect(response.status).toBe(409)
    expect(response.headers.get('retry-after')).toBeTruthy()
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each([['42501', 403], ['55P03', 409], ['XX000', 500]] as const)('maps SQLSTATE %s and releases the lease without partial success', async (code, status) => {
    const { rpc, release } = setup()
    rpc.mockResolvedValue({ error: { code, message: 'SQL failure' }, data: null })
    const response = await post(request())
    expect(response.status).toBe(status)
    expect(await response.json()).toMatchObject({ success: false })
    expect(release).toHaveBeenCalledTimes(1)
  })
})
