import { PostgrestClient } from '@supabase/postgrest-js'
import { v4 as uuid } from 'uuid'
import { createPendingInstance, prepareHelpInstance } from '@/lib/robots/create-pending-instance'
import { claimHelpInstance, releaseDeniedHelpInstance } from '@/app/robots/help-instance-binding'
import { prepareRememberedHelpInstance } from '@/app/robots/remembered-help-instance'

const actor = uuid(), site = uuid(), session = uuid()
const binding = JSON.stringify([actor, site, session, 'orders'])
const mockUser = jest.fn(), mockRequest = jest.fn()
const mockRest = new PostgrestClient('https://db.example.test/rest/v1', { fetch: mockRequest })
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({
  auth: { getUser: mockUser }, from: (table: string) => mockRest.from(table),
}) }))

const prepare = (live = () => true, replace?: string) => prepareHelpInstance(site, actor, live,
  () => claimHelpInstance(binding, replace), { screen: 'orders' }, id => releaseDeniedHelpInstance(binding, id))
const auth = () => ({ data: { user: { id: actor } }, error: null })
const response = (status: number, data: unknown) => ({ status, statusText: '', ok: status < 300,
  headers: new Headers({ 'Content-Type': 'application/json' }), text: async () => JSON.stringify(data),
})
const ready = (id: string) => ({ id, site_id: site, user_id: actor, created_by: actor, is_archived: false, status: 'pending' })
const postedId = () => JSON.parse(mockRequest.mock.calls[0][1].body)[0].id as string

beforeEach(() => {
  mockUser.mockReset().mockResolvedValue(auth()); mockRequest.mockReset(); sessionStorage.clear(); localStorage.clear()
})

describe('opt-in resource conversations', () => {
  const canvas = uuid()
  const open = (action: 'open' | 'new' | 'replace-unavailable' = 'open', resource = canvas, screen = 'canvasEditor') =>
    prepareRememberedHelpInstance(site, actor, screen, resource, () => true, action)
  const insert = () => mockRequest.mockImplementationOnce(async (_url, init) => response(201, ready(JSON.parse(init.body)[0].id)))
  const recover = (id: string) => mockRequest.mockResolvedValueOnce(response(200, { ...ready(id), status: 'completed' }))
  afterEach(() => localStorage.clear())

  it('records the editor UUID on every new instance without rewriting the origin on reopen', async () => {
    const other = uuid()
    insert(); await open()
    insert(); const next = await open('new')
    insert(); await open('open', other)
    recover(next!); expect(await open()).toBe(next)
    expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST', 'POST', 'POST', 'GET'])
    expect(mockRequest.mock.calls.slice(0, 3).map(([, init]) => JSON.parse(init.body)[0].metadata))
      .toEqual([canvas, canvas, other].map(resource_id => ({
        origin: 'embedded', embedded: true, host_screen: 'canvasEditor', resource_type: 'canvas', resource_id,
      })))
  })

  it('distinguishes the library and never persists arbitrary browser locator keys', async () => {
    insert(); await open('open', 'collection', 'canvases')
    insert(); await open('open', 'private-local-key', 'orders')
    expect(mockRequest.mock.calls.map(([, init]) => JSON.parse(init.body)[0].metadata)).toEqual([
      { origin: 'embedded', embedded: true, host_screen: 'canvases', resource_type: 'canvas_collection' },
      { origin: 'embedded', embedded: true, host_screen: 'orders' },
    ])
  })

  it('rejects malformed editor IDs before reserving or posting an instance', async () => {
    expect(await open('open', 'not-a-uuid')).toBeNull()
    expect(localStorage.length).toBe(0)
    expect(mockRequest).not.toHaveBeenCalled()
  })

  it('survives reopening and switching resources; only + moves the saved conversation', async () => {
    insert(); const first = (await open())!
    expect(first).toBe(postedId())
    sessionStorage.clear()
    insert(); const other = (await open('open', uuid()))!
    expect(other).not.toBe(first)
    insert(); expect(await open('open', canvas, 'orders')).not.toBe(first)
    recover(first); expect(await open()).toBe(first)
    insert(); const second = (await open('new'))!
    expect(second).not.toBe(first); expect(second).not.toBeNull()
    recover(second); expect(await open()).toBe(second)
    expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST','POST','POST','GET','POST','GET'])
    expect(localStorage.length).toBe(3)
    expect(JSON.stringify(localStorage)).not.toContain('Assistant Session')
    expect(sessionStorage.length).toBe(0)
  })

  it('preserves the last instance if + is denied and never replaces a hidden row on retry', async () => {
    insert(); const first = (await open())!
    mockRequest.mockResolvedValueOnce(response(403, {code:'42501'})); expect(await open('new')).toBeNull()
    recover(first); expect(await open()).toBe(first)
    mockRequest.mockResolvedValueOnce(response(406, {code:'PGRST116'})); expect(await open()).toBeNull()
    mockRequest.mockResolvedValueOnce(response(200, {...ready(first),is_archived:true})); expect(await open()).toBeNull()
    insert(); const next = (await open('replace-unavailable'))!
    expect(next).not.toBe(first); expect(next).not.toBeNull()
    expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST','POST','GET','GET','GET','POST'])
  })

  it('reconciles an uncertain replacement without a second insert, even after another +', async () => {
    insert(); await open()
    mockRequest.mockRejectedValueOnce(Error('offline')); expect(await open('new')).toBeNull()
    const pending = JSON.parse(mockRequest.mock.calls[1][1].body)[0].id
    recover(pending); expect(await open('new')).toBe(pending)
    recover(pending); expect(await open()).toBe(pending)
    expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST','POST','GET','GET'])
  })

  it('repairs a stale Canvas address only after an explicit, verified read, then reuses it', async () => {
    insert(); const stale = await open()
    mockRequest.mockResolvedValueOnce(response(406, { code: 'PGRST116' }))
    expect(await open()).toBeNull()
    const reconnect = (id: string) => prepareRememberedHelpInstance(site, actor, 'canvasEditor', canvas, () => true, { reconnect: id })
    const existing = uuid()
    const before = JSON.stringify(localStorage)
    expect(await reconnect('new')).toBeNull()
    for (const invalid of [{ site_id: uuid() }, { user_id: uuid() }, { created_by: uuid() }, { is_archived: true }]) {
      mockRequest.mockResolvedValueOnce(response(200, { ...ready(existing), ...invalid }))
      expect(await reconnect(existing)).toBeNull()
      expect(JSON.stringify(localStorage)).toBe(before)
    }
    recover(existing); expect(await reconnect(existing)).toBe(existing)
    recover(existing); expect(await open()).toBe(existing)
    expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST', ...Array(7).fill('GET')])
    const ids = mockRequest.mock.calls.slice(1).map(([url]) => new URL(url).searchParams.get('id'))
    expect(ids).toEqual([`eq.${stale}`, ...Array(6).fill(`eq.${existing}`)])
  })

  it('retains the last confirmed address when a replacement never arrives, without guessing on retry', async () => {
    insert(); const first = (await open())!
    mockRequest.mockRejectedValueOnce(Error('offline')); expect(await open('new')).toBeNull()
    mockRequest.mockResolvedValueOnce(response(406, { code: 'PGRST116' }))
    expect(await open()).toBeNull()
    expect(new URL(mockRequest.mock.calls[2][0]).searchParams.get('id')).not.toBe(`eq.${first}`)
    expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toMatchObject({ previousId: first, pending: true })
    recover(first)
    expect(await prepareRememberedHelpInstance(site, actor, 'canvasEditor', canvas, () => true, { reconnect: first })).toBe(first)
    expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual({ id: first })
    expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST','POST','GET','GET'])
  })

  it('does not overwrite a different tab’s selection during reconnection', async () => {
    insert(); await open()
    const other = uuid(), existing = uuid()
    mockRequest.mockImplementationOnce(async () => {
      localStorage.setItem(localStorage.key(0)!, JSON.stringify({ id: other }))
      return response(200, ready(existing))
    })
    expect(await prepareRememberedHelpInstance(site, actor, 'canvasEditor', canvas, () => true, { reconnect: existing })).toBeNull()
    recover(other); expect(await open()).toBe(other)
  })

  it('isolates owner and workspace, validating the session before claiming an address', async () => {
    insert(); const first = await open()
    const otherActor = uuid(), otherSite = uuid()
    const prepareIn = (s: string, a: string) => prepareRememberedHelpInstance(s,a,'canvasEditor',canvas,()=>true,'open')
    expect(await prepareIn(site,otherActor)).toBeNull()
    expect(mockRequest).toHaveBeenCalledTimes(1)
    for (const [s,a] of [[otherSite,actor],[site,otherActor]]) {
      mockUser.mockResolvedValueOnce({data:{user:{id:a}},error:null})
      mockRequest.mockImplementationOnce(async (_url,init) => {
        const [row]=JSON.parse(init.body)
        return response(201,{...row,is_archived:false})
      })
      const next=await prepareIn(s,a)
      expect(next).not.toBeNull(); expect(next).not.toBe(first)
    }
    expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST','POST','POST'])
  })
})

it('does not tag standalone Robots as embedded', async () => {
  mockRequest.mockImplementationOnce(async (_url, init) => response(201, ready(JSON.parse(init.body)[0].id)))
  expect((await createPendingInstance(site, () => true))?.id).toBe(postedId())
  expect(JSON.parse(mockRequest.mock.calls[0][1].body)[0]).not.toHaveProperty('metadata')
})

it('posts fixed pending fields and the host screen, then exact-reads that address on reopen', async () => {
  mockRequest.mockImplementationOnce(async (_url, init) => {
    expect(init.method).toBe('POST')
    const [row] = JSON.parse(init.body)
    expect(row).toEqual({ id: expect.any(String), created_by: actor, user_id: actor, site_id: site,
      name: 'Assistant Session', status: 'pending', instance_type: 'ubuntu',
      metadata: { origin: 'embedded', embedded: true, host_screen: 'orders' } })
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
it('only creates on explicit intent after an empty lookup or a missing exact row', async () => {
  const resource = uuid(), missing = jest.fn()
  const lookup = () => prepareRememberedHelpInstance(site, actor, 'canvasEditor', resource, () => true, 'lookup', missing)
  const create = (createFrom: string | null) => prepareRememberedHelpInstance(site, actor, 'canvasEditor', resource, () => true, { createFrom })
  const accept = () => mockRequest.mockImplementationOnce(async (_url, init) => response(201, ready(JSON.parse(init.body)[0].id)))
  expect(await lookup()).toBeNull()
  expect(missing).toHaveBeenCalledWith(null)
  expect(mockRequest).not.toHaveBeenCalled()
  expect(localStorage.length).toBe(0)
  accept(); const first = await create(null)
  expect(first).toBe(postedId())
  expect(JSON.parse(mockRequest.mock.calls[0][1].body)[0].metadata).toEqual({
    origin: 'embedded', embedded: true, host_screen: 'canvasEditor', resource_type: 'canvas', resource_id: resource,
  })
  expect(await create(null)).toBeNull()
  for (const status of [403, 503]) {
    mockRequest.mockResolvedValueOnce(response(status, { code: 'failed' }))
    expect(await lookup()).toBeNull()
  }
  expect(missing).toHaveBeenCalledTimes(1)
  mockRequest.mockResolvedValueOnce(response(406, { code: 'PGRST116' }))
  expect(await lookup()).toBeNull()
  expect(missing).toHaveBeenLastCalledWith(JSON.stringify({ id: first }))
  accept(); const next = await create(missing.mock.lastCall![0])
  expect(next).not.toBeNull(); expect(next).not.toBe(first)
  mockRequest.mockResolvedValueOnce(response(200, ready(next!)))
  expect(await lookup()).toBe(next)
  expect(mockRequest.mock.calls.map(([, init]) => init.method)).toEqual(['POST','GET','GET','GET','POST','GET'])
})
