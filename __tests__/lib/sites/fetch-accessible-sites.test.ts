import { fetchAccessibleSitesClient } from "@/lib/sites/fetch-accessible-sites"
import { SITE_READ_ATTEMPT_MS } from '@/lib/sites/selector-deadlines'

describe("fetchAccessibleSitesClient", () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
    jest.restoreAllMocks()
    jest.useRealTimers()
  })

  it.each([null, {}, { sites: null }, { sites: [null] }, { sites: [{}] }, { sites: [{ id: '' }] }])(
    'rejects malformed successful responses instead of reporting a revoked site list: %j', async payload => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => payload })
      const result = await fetchAccessibleSitesClient({})
      expect(result.error?.message).toBe('Invalid sites response')
      expect(global.fetch).toHaveBeenCalledTimes(1)
      expect(result.unauthorized).toBe(false)
    },
  )

  it('distinguishes a confirmed empty list from unreadable JSON', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ sites: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => { throw new SyntaxError('Invalid JSON') } })
    expect((await fetchAccessibleSitesClient({})).error).toBeNull()
    expect((await fetchAccessibleSitesClient({})).error).not.toBeNull()
  })

  it('rejects malformed demo lists as errors too', async () => {
    const result = await fetchAccessibleSitesClient({ _isDemo: true, rpc: async () => ({ data: null, error: null }) })
    expect(result.error?.message).toBe('Invalid sites response')
  })

  it("uses the demo RPC and ignores empty PostgREST objects by snapshotting them", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: "demo-1" }], error: null })
    const result = await fetchAccessibleSitesClient({ _isDemo: true, rpc })
    expect(rpc).toHaveBeenCalledWith("get_my_accessible_sites")
    expect(result).toEqual({
      sites: [{ id: "demo-1" }],
      error: null,
      aborted: false,
      unauthorized: false,
      authoritative: true,
    })
  })

  it("loads real sites from /api/sites instead of the RPC", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, sites: [{ id: "site-1" }] }),
    }) as unknown as typeof fetch

    const rpc = jest.fn()
    const result = await fetchAccessibleSitesClient({ rpc })
    expect(rpc).not.toHaveBeenCalled()
    expect(global.fetch).toHaveBeenCalledWith("/api/sites?view=selector", { credentials: "include", signal: expect.any(AbortSignal) })
    expect(result.authoritative).toBe(true)
    expect(result.sites).toEqual([{ id: "site-1" }])
    expect(result.error).toBeNull()
    expect(result.unauthorized).toBe(false)
  })

  it.each([403, 503])('distinguishes a location denial from a temporary failure (%s)', async status => {
    jest.useFakeTimers()
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status, json: async () => null })
    const pending = fetchAccessibleSitesClient({}, { hasLocalSession: true })
    await jest.runAllTimersAsync()
    const result = await pending
    expect(global.fetch).toHaveBeenCalledTimes(status === 403 ? 1 : 2)
    expect(result.forbidden).toBe(status === 403 ? true : undefined)
    expect(result.unauthorized).toBe(false)
    expect(result.error?.message).toContain(String(status))
  })

  it("treats 401 from /api/sites as unauthorized instead of a load failure", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ success: false, error: "Not authenticated" }),
    }) as unknown as typeof fetch

    const result = await fetchAccessibleSitesClient({})
    expect(result.sites).toEqual([])
    expect(result.unauthorized).toBe(true)
    expect(result.aborted).toBe(false)
    expect(result.error?.message).toBe("Not authenticated")
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it("preserves legacy detail response compatibility", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, sites: [{ id: "site-1" }], detail: { id: "site-1", logo_url: "a" } }),
    }) as unknown as typeof fetch

    const rpc = jest.fn()
    const result = await fetchAccessibleSitesClient({ rpc })
    expect(global.fetch).toHaveBeenCalledWith("/api/sites?view=selector", { credentials: "include", signal: expect.any(AbortSignal) })
    expect(result.detail).toEqual({ id: "site-1", logo_url: "a" })
  })

  it("returns an aborted flag instead of a blank {} error", async () => {
    const abortError = { name: "AbortError", message: "The user aborted a request." }
    const rpc = jest.fn().mockResolvedValue({ data: null, error: abortError })
    const result = await fetchAccessibleSitesClient({ _isDemo: true, rpc })
    expect(result.aborted).toBe(true)
    expect(result.error?.message).toBe("The user aborted a request.")
  })

  it("passes cancellation to HTTP and reports abort even during JSON consumption", async () => {
    const controller = new AbortController()
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => {
      controller.abort()
      throw new DOMException("Aborted", "AbortError")
    } })
    const result = await fetchAccessibleSitesClient({}, { signal: controller.signal })
    expect(global.fetch).toHaveBeenCalledWith("/api/sites?view=selector", {
      credentials: "include", signal: expect.objectContaining({ aborted: true }),
    })
    expect(result.aborted).toBe(true)
    expect(result.unauthorized).toBe(false)
  })

  it("keeps cache authority explicit and supports one fresh selector read", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true,
      json: async () => ({ sites: [], authoritative: false }) })
    expect((await fetchAccessibleSitesClient({})).authoritative).toBe(false)
    await fetchAccessibleSitesClient({}, { fresh: true })
    expect(global.fetch).toHaveBeenLastCalledWith("/api/sites?view=selector&fresh=1", {
      credentials: "include", signal: expect.any(AbortSignal),
    })
  })

  it.each([0, 408, 429, 503])('recovers a fresh selector once after %s and honors Retry-After', async status => {
    jest.useFakeTimers()
    jest.spyOn(Math, 'random').mockReturnValue(0.5)
    const transport = jest.fn()
    if (status) transport.mockResolvedValueOnce({ status, headers: { get: () => '2' } })
    else transport.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    transport.mockResolvedValueOnce({ ok: true, json: async () => ({ sites: [{ id: 'allowed' }] }) })
    global.fetch = transport
    const { signal } = new AbortController()
    const pending = fetchAccessibleSitesClient({}, { signal, fresh: true })
    await jest.advanceTimersByTimeAsync(status ? 1999 : 249)
    expect(transport).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(1)
    expect(await pending).toMatchObject({ sites: [{ id: 'allowed' }], error: null, authoritative: true })
    expect(transport.mock.calls).toEqual(Array(2).fill(['/api/sites?view=selector&fresh=1', { credentials: 'include', signal: expect.any(AbortSignal) }]))
    expect(transport.mock.calls[0][1].signal).not.toBe(transport.mock.calls[1][1].signal)
  })

  it('does not multiply the cookie-race and transport retry budgets', async () => {
    jest.useFakeTimers()
    global.fetch = jest.fn().mockResolvedValueOnce({ status: 503 }).mockResolvedValue({ status: 401 })
    const pending = fetchAccessibleSitesClient({}, { hasLocalSession: true })
    await jest.runAllTimersAsync()
    expect(await pending).toMatchObject({ unauthorized: true, sites: [], error: { message: 'Not authenticated' } })
    expect(global.fetch).toHaveBeenCalledTimes(2)
  })

  it('times out stalled body reads and silently retries once with a fresh deadline', async () => {
    jest.useFakeTimers()
    const transport = jest.fn((_url, { signal }: { signal: AbortSignal }) => Promise.resolve({ ok: true,
      json: () => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    }))
    global.fetch = transport as unknown as typeof fetch
    const pending = fetchAccessibleSitesClient({})
    await jest.advanceTimersByTimeAsync(SITE_READ_ATTEMPT_MS - 1)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(transport.mock.calls[0][1].signal.aborted).toBe(false)
    await jest.advanceTimersByTimeAsync(501)
    expect(transport.mock.calls[0][1].signal.aborted).toBe(true)
    expect(transport.mock.calls[1][1].signal.aborted).toBe(false)
    await jest.advanceTimersByTimeAsync(SITE_READ_ATTEMPT_MS)
    expect(await pending).toMatchObject({ aborted: false, unauthorized: false, error: { message: expect.stringContaining('timed out') } })
    expect(transport).toHaveBeenCalledTimes(2)
  })

  it('does not start an overlapping attempt or drop a denial when fetch ignores timeout', async () => {
    jest.useFakeTimers()
    let finish!: (res: Response) => void
    global.fetch = jest.fn(() => new Promise<Response>(resolve => { finish = resolve }))
    const pending = fetchAccessibleSitesClient({}, { hasLocalSession: true })
    await jest.advanceTimersByTimeAsync(SITE_READ_ATTEMPT_MS + 500)
    expect(global.fetch).toHaveBeenCalledTimes(1)
    finish({ status: 403 } as Response)
    expect(await pending).toMatchObject({ forbidden: true, aborted: false })
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it('does not retry ahead of a long Retry-After', async () => {
    global.fetch = jest.fn().mockResolvedValue({ status: 429, headers: { get: () => '60' } })
    expect((await fetchAccessibleSitesClient({})).error?.message).toContain('429')
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it.each([[35_000, 35_000], [90_000, 60_000], [-1, 0], [null, 0]])('bounds the cache freshness hint %s', async (hint, expected) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true,
      json: async () => ({ sites: [], authoritative: false, revalidateAfterMs: hint }) })
    expect((await fetchAccessibleSitesClient({})).revalidateAfterMs).toBe(expected)
  })
})
