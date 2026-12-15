import { PostgrestClient } from '@supabase/postgrest-js'
import { v4 as uuid } from 'uuid'
import { prepareHelpInstance } from '@/lib/robots/create-pending-instance'
import { claimHelpInstance, releaseDeniedHelpInstance } from '@/app/robots/help-instance-binding'

const actor = uuid(), site = uuid(), session = uuid()
const binding = JSON.stringify([actor, site, session, 'orders'])
const mockUser = jest.fn(), mockRequest = jest.fn()
const mockRest = new PostgrestClient('https://db.example.test/rest/v1', { fetch: mockRequest })
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({
  auth: { getUser: mockUser }, from: (table: string) => mockRest.from(table),
}) }))

const prepare = (live = () => true, replace?: string) => prepareHelpInstance(site, actor, live,
  () => claimHelpInstance(binding, replace), id => releaseDeniedHelpInstance(binding, id))
const auth = () => ({ data: { user: { id: actor } }, error: null })
const response = (status: number, data: unknown) => ({ status, statusText: '', ok: status < 300,
  headers: new Headers({ 'Content-Type': 'application/json' }), text: async () => JSON.stringify(data),
})
const ready = (id: string) => ({ id, site_id: site, user_id: actor, created_by: actor, is_archived: false, status: 'pending' })
const postedId = () => JSON.parse(mockRequest.mock.calls[0][1].body)[0].id as string

beforeEach(() => {
  mockUser.mockReset().mockResolvedValue(auth()); mockRequest.mockReset(); sessionStorage.clear()
})

it('posts only fixed pending fields under the authenticated actor, then exact-reads that address on reopen', async () => {
  mockRequest.mockImplementationOnce(async (_url, init) => {
    expect(init.method).toBe('POST')
    const [row] = JSON.parse(init.body)
    expect(row).toEqual({ id: expect.any(String), created_by: actor, user_id: actor, site_id: site,
      name: 'Assistant Session', status: 'pending', instance_type: 'ubuntu' })
    expect(Array.from(new URL(_url).searchParams.keys()).sort()).toEqual(['columns', 'select'])
    return response(201, ready(row.id))
  })
  const id = await prepare(); expect(id).toBe(postedId())
  expect(mockRequest).toHaveBeenCalledTimes(1)
  mockRequest.mockImplementationOnce(async (url, init) => {
    expect(init.method).toBe('GET')
    expect(new URL(url).pathname).toBe('/rest/v1/remote_instances')
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ id: `eq.${id}`, created_by: `eq.${actor}`,
      user_id: `eq.${actor}`, site_id: `eq.${site}`, is_archived: 'eq.false', select: 'id,site_id,user_id,created_by,is_archived,status' })
    // Reopening this exact host can recover its row after a turn, not just while pending.
    return response(200, { ...ready(id!), status: 'completed' })
  })
  expect(await prepare()).toBe(id); expect(mockUser).toHaveBeenCalledTimes(2)
})

it('reconciles a lost acknowledgement without another insert or a latest-row guess, including another explicit +', async () => {
  const prior = uuid()
  mockRequest.mockRejectedValueOnce(new TypeError('Connection lost'))
  expect(await prepare(() => true, prior)).toBeNull()
  const id = postedId()
  for (const result of [response(403, { code: '42501' }), response(406, { code: 'PGRST116' }),
    response(200, { ...ready(id), created_by: uuid() }), response(200, { ...ready(id), site_id: uuid() }),
    response(200, { ...ready(id), is_archived: true }), response(200, ready(uuid()))]) {
    mockRequest.mockResolvedValueOnce(result)
    expect(await prepare(() => true, prior)).toBeNull()
  }
  mockRequest.mockResolvedValueOnce(response(200, ready(id)))
  expect(await prepare(() => true, prior)).toBe(id)
  expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST', ...Array(7).fill('GET')])
  for (const [url] of mockRequest.mock.calls.slice(1)) expect(new URL(url).searchParams.get('id')).toBe(`eq.${id}`)
})

it('allows explicit recovery after a definitive rejected insert; a hidden existing row is never replaced', async () => {
  mockRequest.mockResolvedValueOnce(response(403, { code: '42501' }))
  expect(await prepare()).toBeNull()
  expect(sessionStorage.length).toBe(0)
  expect(mockRequest).toHaveBeenCalledTimes(1)
  mockRequest.mockImplementationOnce(async (_url, init) => response(201, ready(JSON.parse(init.body)[0].id)))
  const id = await prepare()
  expect(id).not.toBeNull()
  mockRequest.mockResolvedValueOnce(response(403, { code: '42501' }))
  expect(await prepare()).toBeNull()
  expect(claimHelpInstance(binding)).toEqual({ id, insert: false })
})

it.each(['wrong actor', 'anonymous', 'missing', 'auth failure'])('does not claim an address or issue a write for %s', async reason => {
  const user = reason === 'wrong actor' ? { id: uuid() } : reason === 'anonymous' ? { id: actor, is_anonymous: true } : null
  mockUser.mockResolvedValue({ data: { user }, error: reason === 'auth failure' ? new Error() : null })
  expect(await prepare()).toBeNull(); expect(sessionStorage.length).toBe(0)
  expect(mockRequest).not.toHaveBeenCalled()
})

it.each(['scope loss', 'timeout'])('never inserts after %s during authentication', async reason => {
  jest.useFakeTimers()
  try {
    let resolve!: (value: ReturnType<typeof auth>) => void
    mockUser.mockReturnValueOnce(new Promise(r => { resolve = r }))
    let live = true
    const result = prepare(() => live)
    if (reason === 'timeout') await jest.advanceTimersByTimeAsync(16_000)
    else live = false
    resolve(auth()); expect(await result).toBeNull()
    expect(mockRequest).not.toHaveBeenCalled(); expect(sessionStorage.length).toBe(0)
  } finally { jest.useRealTimers() }
})

it('rejects stale insert publication and only exact-reads the reserved identity after scope restores', async () => {
  let resolve!: (value: ReturnType<typeof response>) => void
  const called = new Promise<void>(start => mockRequest.mockImplementationOnce(() => {
    start(); return new Promise(done => { resolve = done })
  }))
  let live = true
  const result = prepare(() => live)
  await called
  live = false; const id = postedId()
  resolve(response(201, ready(id))); expect(await result).toBeNull()
  mockRequest.mockResolvedValueOnce(response(200, ready(id)))
  expect(await prepare()).toBe(id)
  expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST', 'GET'])
})