/** @jest-environment node */

import { POST } from '@/app/api/agents/chat/intervention/route'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { readWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'
import { checkRateLimit } from '@/lib/redis/control-plane'

jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
jest.mock('@/lib/permissions/workspace-screen-scope', () => ({ readWorkspaceScreenScope: jest.fn() }))
jest.mock('@/lib/redis/control-plane', () => ({ checkRateLimit: jest.fn() }))

const siteId = '00000000-0000-4000-8000-000000000001'
const conversationId = '00000000-0000-4000-8000-000000000002'
const messageId = '00000000-0000-4000-8000-000000000003'
const userId = '00000000-0000-4000-8000-000000000004'
const agentId = '00000000-0000-4000-8000-000000000005'
const leadId = '00000000-0000-4000-8000-000000000006'
const auth = { getSession: jest.fn() }
const from = jest.fn()
const rpc = jest.fn()
const originalApi = process.env.API_SERVER_URL
const originalPublicApi = process.env.NEXT_PUBLIC_API_SERVER_URL

function query(data: unknown, error: unknown = null) {
  const chain = { select: jest.fn(), eq: jest.fn(), maybeSingle: jest.fn().mockResolvedValue({ data, error }) }
  chain.select.mockReturnValue(chain)
  chain.eq.mockReturnValue(chain)
  return chain
}

function request(body: unknown = {}, headers: Record<string, string> = {}) {
  return new Request('http://localhost:3000/api/agents/chat/intervention', {
    method: 'POST',
    headers: { cookie: 'sb-test=session', origin: 'http://localhost:3000', 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify({ site_id: siteId, conversationId, message: 'Hello', ...body as object }),
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.API_SERVER_URL = 'http://localhost:3001'
  delete process.env.NEXT_PUBLIC_API_SERVER_URL
  jest.mocked(requireSiteAccess).mockResolvedValue({
    userId, role: 'owner', userEmail: null,
    supabase: { auth, from, rpc } as unknown as Awaited<ReturnType<typeof requireSiteAccess>>['supabase'] & {},
  })
  rpc.mockResolvedValue({ data: true, error: null })
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'user-token', user: { id: userId } } }, error: null })
  from.mockReset().mockReturnValue(query({ id: conversationId, site_id: siteId, agent_id: agentId, lead_id: leadId, visitor_id: null }))
  jest.mocked(fetch).mockReset().mockResolvedValue(Response.json({
    success: true, data: { conversation_id: conversationId, message: { message_id: messageId },
      channel_send: { success: true, method: 'voice_agent_call', callId: 'call-1' } },
  }))
})

afterAll(() => {
  if (originalApi === undefined) delete process.env.API_SERVER_URL
  else process.env.API_SERVER_URL = originalApi
  if (originalPublicApi === undefined) delete process.env.NEXT_PUBLIC_API_SERVER_URL
  else process.env.NEXT_PUBLIC_API_SERVER_URL = originalPublicApi
})

it('forwards one authenticated intervention using server-owned identities and returns saved/call IDs', async () => {
  const response = await POST(request({ user_id: 'forged-user', agentId: 'forged-agent', lead_id: 'forged-lead', channel: 'voice' }))
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.json()).toEqual({ success: true, data: {
    conversation_id: conversationId, message: { message_id: messageId },
    channel_send: { success: true, method: 'voice_agent_call', callId: 'call-1' },
  } })
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, options] = jest.mocked(fetch).mock.calls[0]
  expect(String(url)).toBe('http://localhost:3001/api/agents/chat/intervention')
  expect(options).toMatchObject({ redirect: 'error', cache: 'no-store', headers: { Authorization: 'Bearer user-token' } })
  expect(options?.headers).not.toHaveProperty('x-api-key')
  expect(JSON.parse(String(options?.body))).toEqual({
    conversationId, conversation_id: conversationId, site_id: siteId, user_id: userId,
    agentId, lead_id: leadId, message: 'Hello',
  })
  expect(rpc).toHaveBeenCalledWith('user_can', { p_site_id: siteId, p_command: 'insert' })
})

const newLeadDraft = { lead_id: leadId, channel: 'email', subject: 'Order update' }

it.each([2, 3])('admits only the current version of a scoped supplier contact (%i)', async version => {
  const settings = query({ channels: { email: { enabled: true, status: 'connected' } } })
  const supplier = query({ id: leadId, name: 'Supplier', version: 2,
    supplier_contacts: [{ id: messageId, name: 'Primary Contact', email: 'supplier@example.test', is_primary: true }] })
  const agent = { ...query({}), or: jest.fn().mockReturnThis(), single: jest.fn().mockResolvedValue({ data: { id: agentId } }) }
  agent.select.mockReturnValue(agent)
  agent.eq.mockReturnValue(agent)
  const insert = jest.fn().mockReturnValue({ select: () => ({ single: async () => ({ data: {
    id: conversationId, site_id: siteId, agent_id: agentId, lead_id: null, channel: 'email',
  } }) }) })
  const reads: Record<string, unknown> = { settings, suppliers: supplier, agents: agent, conversations: { insert } }
  from.mockImplementation(table => reads[table as string])
  const result = await POST(request({ conversationId: undefined, new_supplier_message: { supplier_id: leadId, channel: 'email', subject: 'Purchase order', version } }))
  expect(settings.eq).toHaveBeenCalledWith('site_id', siteId)
  expect(supplier.eq).toHaveBeenCalledWith('site_id', siteId)
  if (version !== 2) {
    expect(result.status).toBe(409)
    expect(fetch).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
  } else {
    expect(result.status).toBe(200)
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ lead_id: null, custom_data: expect.objectContaining({
      supplier_target: { supplier_id: leadId, contact_id: messageId, version: 2, channel: 'email' },
    }) }))
    expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).not.toHaveProperty('lead_id')
  }
})

function mockNewLeadConversation(lead: unknown = { id: leadId, name: 'Test lead', email: 'lead@example.test' }, asset?: unknown, channel = 'email') {
  const settings = query({ channels: { email: { enabled: true, status: 'connected' }, connections: [
    { type: 'whatsapp', status: 'connected', zavu_sender_id: 'workspace-sender' },
  ] } })
  const recipient = query(lead)
  const agent = { ...query({}), or: jest.fn().mockReturnThis(), single: jest.fn().mockResolvedValue({ data: { id: agentId } }) }
  agent.select.mockReturnValue(agent)
  agent.eq.mockReturnValue(agent)
  const conversation = { id: conversationId, site_id: siteId, agent_id: agentId, lead_id: leadId, channel }
  const insert = jest.fn().mockReturnValue({ select: () => ({ single: async () => ({ data: conversation }) }) })
  const attachment = query(asset)
  const copy = query({ id: messageId })
  const tables: Record<string, unknown> = { settings, leads: recipient, agents: agent, assets: attachment, conversations: { insert }, copywriting: copy }
  from.mockImplementation(table => table === 'sites' ? query(null, { code: '42703' }) : tables[table as string])
  return { settings, recipient, insert, attachment, copy }
}

function copyTestRequest(kind: 'newsletter' | 'whatsapp', body = 'Hello there', change = {}) {
  return request({ conversationId: undefined, message: '', copy_test: { copy_id: messageId, lead_id: leadId,
    draft: { kind, title: 'A spring update', body } }, ...change })
}

function allowCopyTests() {
  jest.mocked(readWorkspaceScreenScope).mockResolvedValue({ role: 'owner', status: 'ready', blockedScreens: [], locationRestricted: false })
  jest.mocked(checkRateLimit).mockResolvedValue({ allowed: true, limit: 8, remaining: 7, resetMs: 600_000, unavailable: false })
}

it.each([
  ['newsletter', 'email', 'Hello there', '[TEST] A spring update'],
  ['whatsapp', 'whatsapp', '[TEST] Hello there', undefined],
] as const)('dispatches the %s test exactly once through the selected lead channel', async (kind, channel, message, subject) => {
  allowCopyTests()
  const { copy, recipient, insert } = mockNewLeadConversation({ id: leadId, name: 'Test lead', email: 'lead@example.test', phone: '+14155550101' })
  const result = await POST(copyTestRequest(kind))
  expect(result.status).toBe(200)
  expect(copy.eq.mock.calls).toEqual([['site_id', siteId], ['id', messageId]])
  expect(recipient.eq.mock.calls).toEqual([['site_id', siteId], ['id', leadId]])
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ channel, lead_id: leadId, ...(subject ? { title: subject } : {}) }))
  expect(fetch).toHaveBeenCalledTimes(1)
  const payload = JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))
  expect(payload).toMatchObject({ message, lead_id: leadId, site_id: siteId })
  expect(payload.conversation_title).toBe(subject)
  expect(payload).not.toHaveProperty('copy_test')
})

it('never dispatches invalid, rate-limited or foreign copy tests', async () => {
  allowCopyTests()
  const { copy, insert } = mockNewLeadConversation()
  expect((await POST(copyTestRequest('newsletter', 'Hello {{name}}'))).status).toBe(400)
  expect((await POST(copyTestRequest('whatsapp', 'x'.repeat(1018)))).status).toBe(400)
  expect((await POST(copyTestRequest('newsletter', 'hello', { new_lead_message: newLeadDraft }))).status).toBe(400)
  copy.maybeSingle.mockResolvedValueOnce({ data: null })
  expect((await POST(copyTestRequest('newsletter'))).status).toBe(404)
  jest.mocked(checkRateLimit).mockResolvedValueOnce({ allowed: false, limit: 8, remaining: 0, resetMs: 600_000, unavailable: false })
  expect((await POST(copyTestRequest('newsletter'))).status).toBe(429)
  expect(insert).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('starts a lead thread via the same intervention dispatcher using server-owned identities', async () => {
  const { recipient, insert } = mockNewLeadConversation()
  const response = await POST(request({ conversationId: undefined, new_lead_message: newLeadDraft,
    lead_id: 'forged', agentId: 'forged', user_id: 'forged' }))
  expect(response.status).toBe(200)
  expect(recipient.eq).toHaveBeenCalledWith('site_id', siteId)
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Order update', channel: 'email',
    lead_id: leadId, agent_id: agentId, user_id: userId, site_id: siteId }))
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toMatchObject({
    conversation_id: conversationId, conversation_title: 'Order update', lead_id: leadId, user_id: userId, agentId,
  })
})

it.each([null, { id: leadId, email: 'invalid' }])('does not create or dispatch for an unavailable lead route', async lead => {
  const { insert } = mockNewLeadConversation(lead)
  expect((await POST(request({ conversationId: undefined, new_lead_message: newLeadDraft }))).status).toBe(lead ? 409 : 404)
  expect(insert).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it.each([200, 409, 503])('checks scoped settings for a new WhatsApp lead message (%i)', async status => {
  const { settings, insert } = mockNewLeadConversation({ id: leadId, name: 'Test lead', phone: '+14155550101' }, undefined, 'whatsapp')
  if (status !== 200) settings.maybeSingle.mockResolvedValueOnce({ data: null, error: status === 503 ? { code: '57014' } : null })
  const response = await POST(request({ conversationId: undefined, new_lead_message: { lead_id: leadId, channel: 'whatsapp' } }))
  expect(response.status).toBe(status)
  expect(settings.select).toHaveBeenCalledWith('channels')
  expect(settings.eq).toHaveBeenCalledWith('site_id', siteId)
  if (status === 200) {
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ channel: 'whatsapp', custom_data: expect.objectContaining({ channel_delivery: true }) }))
    expect(fetch).toHaveBeenCalledTimes(1)
  } else {
    expect(insert).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  }
})

it('does not let a new lead draft override an existing conversation or the write permission check', async () => {
  expect((await POST(request({ new_lead_message: newLeadDraft }))).status).toBe(400)
  rpc.mockResolvedValueOnce({ data: false, error: null })
  expect((await POST(request({ conversationId: undefined, new_lead_message: newLeadDraft }))).status).toBe(403)
  expect(from).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('returns the saved conversation link if an outbound send was not confirmed', async () => {
  mockNewLeadConversation()
  jest.mocked(fetch).mockResolvedValueOnce(Response.json({
    success: true, data: { message: { message_id: messageId }, channel_send: { success: true, method: 'none' } },
  }))
  const response = await POST(request({ conversationId: undefined, new_lead_message: newLeadDraft }))
  expect(response.status).toBe(502)
  expect(await response.json()).toMatchObject({ success: false, conversation_id: conversationId })
})

it('resolves attachment media only from the same workspace and configured public storage', async () => {
  const original = process.env.NEXT_PUBLIC_SUPABASE_URL
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://storage.example.test'
  try {
    const media_url = 'https://storage.example.test/storage/v1/object/public/assets/assets/file.pdf'
    const { attachment } = mockNewLeadConversation(undefined, { file_path: media_url, file_type: 'application/pdf' })
    const draft = { ...newLeadDraft, asset_id: messageId }
    expect((await POST(request({ conversationId: undefined, new_lead_message: draft, message: '' }))).status).toBe(200)
    expect(attachment.eq).toHaveBeenCalledWith('site_id', siteId)
    expect(attachment.eq).toHaveBeenCalledWith('is_public', true)
    expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toMatchObject({
      message: '', media_url, message_type: 'document', mime_type: 'application/pdf',
    })
    jest.mocked(fetch).mockClear()
    const { insert } = mockNewLeadConversation(undefined, { file_path: 'https://untrusted.example.test/file.pdf', file_type: 'application/pdf' })
    expect((await POST(request({ conversationId: undefined, new_lead_message: draft }))).status).toBe(409)
    expect(insert).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = original
  }
})

it.each(['whatsapp', 'telegram', 'messenger'])('forwards audio for authoritative %s channel', async channel => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, channel }))
  expect((await POST(request({ response_format: 'audio', channel: 'email' }))).status).toBe(200)
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toMatchObject({ response_format: 'audio' })
})

it('uses legacy persisted channel metadata when the direct channel is absent', async () => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, custom_data: { channel: 'telegram' } }))
  expect((await POST(request({ response_format: 'audio' }))).status).toBe(200)
})

it.each(['web', 'email', 'instagram', 'sms', 'voice', 'facebook', 'unknown'])('rejects audio on %s despite a forged supported channel', async channel => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, lead_id: leadId, channel, custom_data: { channel: 'whatsapp' } }))
  const response = await POST(request({ response_format: 'audio', channel: 'whatsapp' }))
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ execution_started: false, error: { code: 'RESPONSE_FORMAT_UNSUPPORTED' } })
  expect(fetch).not.toHaveBeenCalled()
})

it.each([null, '', 'video', 'Audio', 1, {}])('rejects invalid response format %j', async response_format => {
  expect((await POST(request({ response_format }))).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})

it.each(['text', undefined])('preserves optional response format %s', async response_format => {
  expect((await POST(request({ response_format }))).status).toBe(200)
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body)).response_format).toBe(response_format)
})

it.each(['audio', undefined])('restores saved audio on retry with request format %s', async response_format => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, channel: 'whatsapp' }))
    .mockReturnValueOnce(query({ content: 'Original', custom_data: { command_status: 'failed', response_format: 'audio' } }))
  expect((await POST(request({ message_id: messageId, response_format }))).status).toBe(200)
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toMatchObject({ response_format: 'audio', message_id: messageId, message: 'Original' })
})

it('rejects changing the saved response format on retry', async () => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, channel: 'whatsapp' }))
    .mockReturnValueOnce(query({ content: 'Original', custom_data: { command_status: 'failed', response_format: 'audio' } }))
  expect((await POST(request({ message_id: messageId, response_format: 'text' }))).status).toBe(409)
  expect(fetch).not.toHaveBeenCalled()
})

it.each(['preparing', 'preparation_failed', 'dispatching', 'sent', 'unknown'])('does not replay an audio receipt in %s state', async state => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, channel: 'whatsapp' }))
    .mockReturnValueOnce(query({ content: 'Original', custom_data: {
      command_status: 'failed', response_format: 'audio', audio_delivery: { state },
    } }))
  expect((await POST(request({ message_id: messageId }))).status).toBe(409)
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects a saved audio retry after switching to an unsupported channel', async () => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, channel: 'email' }))
    .mockReturnValueOnce(query({ content: 'Original', custom_data: { command_status: 'failed', response_format: 'audio' } }))
  expect((await POST(request({ message_id: messageId }))).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})

it.each(['creating', 'submitting', 'pending', 'ready', 'dispatching', 'accepted', 'sent', 'delivered', 'read', 'failed', 'rejected', 'unknown', undefined, 'future-state'])(
  'blocks template receipt %s even with stale failed status', async state => {
    from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, channel: 'whatsapp' }))
      .mockReturnValueOnce(query({ content: 'Original', custom_data: {
        command_status: 'failed', status: 'failed', requested_response_format: 'audio', response_format: 'audio',
        delivery_format: 'template', template_delivery: { state },
      } }))
    expect((await POST(request({ message_id: messageId }))).status).toBe(409)
    expect(fetch).not.toHaveBeenCalled()
  },
)

it('restores explicitly requested Audio on a failed row without a template receipt', async () => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, channel: 'whatsapp' }))
    .mockReturnValueOnce(query({ content: 'Original', custom_data: {
      status: 'failed', command_status: 'failed', requested_response_format: 'audio', response_format: 'audio',
    } }))
  expect((await POST(request({ message_id: messageId }))).status).toBe(200)
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toMatchObject({
    response_format: 'audio', message_id: messageId, message: 'Original',
  })
})

it('allowlists only lifecycle fields and receipt states, never arbitrary metadata on either hop', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(Response.json({ success: true, data: {
    message: { message_id: messageId, custom_data: { status: 'accepted', command_status: 'pending', dispatch_owner: 'chat_intervention',
      phone: 'private', template_delivery: { state: 'pending', provider_payload: { internal: true } } } },
    channel_send: { success: true, delivery_status: 'queued', provider_payload: { internal: true } },
  } }))
  const body = await (await POST(request({ custom_data: { status: 'delivered' } }))).json()
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).not.toHaveProperty('custom_data')
  expect(body.data.message).toEqual({ message_id: messageId, custom_data: { status: 'accepted', command_status: 'pending',
    dispatch_owner: 'chat_intervention', template_delivery: { state: 'pending' } } })
  expect(body.data.channel_send).toEqual({ success: true, delivery_status: 'queued' })
})

it('does not start a voice call or invent a recipient when the inbound conversation has no linked lead', async () => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, agent_id: agentId,
    channel: 'voice', lead_id: null, visitor_id: null,
  }))
  const response = await POST(request({ lead_id: leadId, phone: '+15550000000', title: 'Inbound Voice call' }))
  expect(response.status).toBe(409)
  expect(await response.json()).toMatchObject({ success: false, error: { message: expect.stringContaining('No call started. Link this conversation') } })
  expect(fetch).not.toHaveBeenCalled()
})

it('forwards a linked voice intervention, not an internal assistant turn', async () => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId, agent_id: agentId,
    channel: 'voice', lead_id: leadId, visitor_id: null,
  })).mockReturnValueOnce(query({
    id: leadId, phone: '+12025550123', do_not_call: false,
    voice_call_consent_status: 'granted', voice_call_consent_at: '2026-01-01T00:00:00Z',
  }))
  expect((await POST(request())).status).toBe(200)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(String(jest.mocked(fetch).mock.calls[0][0])).toContain('/api/agents/chat/intervention')
})

it('uses server-only API configuration with the public URL as fallback', async () => {
  process.env.NEXT_PUBLIC_API_SERVER_URL = 'https://api.example.test'
  await POST(request())
  expect(String(jest.mocked(fetch).mock.calls[0][0])).toContain('localhost:3001')
  delete process.env.API_SERVER_URL
  await POST(request())
  expect(String(jest.mocked(fetch).mock.calls[1][0])).toContain('api.example.test')
})

it('denies anonymous, foreign-site, read-only and mismatched session access', async () => {
  jest.mocked(requireSiteAccess).mockResolvedValueOnce({ error: Response.json({}, { status: 401 }) as never })
  expect((await POST(request())).status).toBe(401)
  jest.mocked(requireSiteAccess).mockResolvedValueOnce({ error: Response.json({}, { status: 403 }) as never })
  expect((await POST(request())).status).toBe(403)
  rpc.mockResolvedValueOnce({ data: false, error: null })
  expect((await POST(request())).status).toBe(403)
  auth.getSession.mockResolvedValueOnce({ data: { session: { access_token: 'wrong', user: { id: 'other' } } }, error: null })
  expect((await POST(request())).status).toBe(401)
  expect(fetch).not.toHaveBeenCalled()
})

it('scopes conversations to the authorized site before any upstream side effect', async () => {
  const lookup = query(null)
  from.mockReturnValueOnce(lookup)
  expect((await POST(request())).status).toBe(404)
  expect(lookup.eq).toHaveBeenCalledWith('site_id', siteId)
  expect(lookup.eq).toHaveBeenCalledWith('id', conversationId)
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects malformed, oversized, conflicting and cross-origin input', async () => {
  for (const body of ['{', { message: '' }, { site_id: 'bad' }, { conversation_id: messageId }]) {
    expect((await POST(request(body))).status).toBe(400)
  }
  expect((await POST(request({ padding: 'x'.repeat(256_000) }))).status).toBe(413)
  expect((await POST(request({}, { origin: 'https://evil.test' }))).status).toBe(403)
  expect((await POST(request({}, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
  expect((await POST(request({}, { 'content-type': 'text/plain' }))).status).toBe(415)
  expect(fetch).not.toHaveBeenCalled()
})

it('accepts the loopback browser origin when next dev uses a wildcard bind address', async () => {
  const localRequest = new Request('http://0.0.0.0:3000/api/agents/chat/intervention', {
    method: 'POST', headers: { origin: 'http://localhost:3000', host: 'localhost:3000', 'content-type': 'application/json' },
    body: JSON.stringify({ site_id: siteId, conversationId, message: 'Hello' }),
  })
  expect((await POST(localRequest)).status).toBe(200)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('retries only the original failed team-member row and original text', async () => {
  const lookup = query({ content: 'Original text', custom_data: { command_status: 'failed' } })
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId })).mockReturnValueOnce(lookup)
  expect((await POST(request({ message_id: messageId, message: 'Tampered text' }))).status).toBe(200)
  expect(lookup.eq).toHaveBeenCalledWith('user_id', userId)
  expect(lookup.eq).toHaveBeenCalledWith('role', 'team_member')
  expect(lookup.eq).toHaveBeenCalledWith('conversation_id', conversationId)
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toMatchObject({ message: 'Original text', message_id: messageId })
})

it.each([
  { command_status: 'pending' },
  { command_status: 'failed', status: 'placement_unknown' },
  { command_status: 'failed', call_status: 'placement_unknown' },
  { command_status: 'failed', provider_call_id: 'call-1' },
  { command_status: 'failed', status: 'unverified' },
  { command_status: 'failed', status: 'accepted', outreach_delivery: { state: 'dispatching' }, outreach_deferred_reason: 'delivery_uncertain' },
  { command_status: 'failed', status: 'sent' },
  { command_status: 'failed', status: 'queued' },
  { command_status: 'success', status: 'failed' },
  { command_status: 'failed', call_status: 'ringing' },
  { command_status: 'failed', call_status: 'completed' },
])('does not replay active or ambiguous deliveries: %j', async custom_data => {
  from.mockReturnValueOnce(query({ id: conversationId, site_id: siteId }))
    .mockReturnValueOnce(query({ content: 'Original', custom_data }))
  expect((await POST(request({ message_id: messageId }))).status).toBe(409)
  expect(fetch).not.toHaveBeenCalled()
})

it('preserves a saved message ID on a definite API start failure without exposing backend details', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(Response.json({ success: false,
    data: { conversation_id: conversationId, message_id: messageId },
    error: { code: 'WORKFLOW_START_FAILED', message: 'private database detail' },
  }, { status: 500 }))
  const response = await POST(request())
  expect(response.status).toBe(500)
  const body = await response.json()
  expect(body.data.message_id).toBe(messageId)
  expect(JSON.stringify(body)).not.toContain('private database detail')
})

it('preserves placement uncertainty rather than claiming delivery failed', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(Response.json({ success: true, data: {
    conversation_id: conversationId, message: { message_id: messageId },
    channel_send: { success: false, method: 'voice_agent_call', delivery_status: 'placement_unknown' },
  } }))
  const response = await POST(request())
  expect((await response.json()).data.channel_send.delivery_status).toBe('placement_unknown')
})

it('fails closed on an invalid backend response or network failure without claiming a saved row', async () => {
  for (const response of [new Response('<html>error</html>'), Response.json({ not: 'the contract' })]) {
    jest.mocked(fetch).mockResolvedValueOnce(response)
    const result = await POST(request())
    expect(result.status).toBe(502)
    expect(await result.json()).not.toHaveProperty('data')
  }
  jest.mocked(fetch).mockRejectedValueOnce(new Error('network'))
  expect((await POST(request())).status).toBe(502)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('rejects unconfigured, recursive, credential-bearing or insecure upstream destinations', async () => {
  for (const value of ['', 'http://localhost:3000', 'https://user:secret@api.example.test', 'http://api.example.test', 'https://api.example.test?target=x']) {
    process.env.API_SERVER_URL = value
    expect((await POST(request())).status).toBe(503)
  }
  expect(fetch).not.toHaveBeenCalled()
})