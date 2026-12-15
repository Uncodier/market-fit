import { act, renderHook, waitFor } from "@testing-library/react"
import { useChannelSelector } from "@/app/hooks/useChannelSelector"
import type { SiteChannelSource } from "@/lib/site-channels"

let mockSite: SiteChannelSource | null
const mockSingle = jest.fn()
const mockUpdate = jest.fn()
const mockEq = jest.fn()
const mockSelect = jest.fn()

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: mockSite }) }))
jest.mock("@/lib/supabase/client", () => ({ createClient: () => ({ from: () => ({ select: mockSelect, update: mockUpdate }) }) }))

const leadData = { id: "lead", phone: "+15551234567", email: "lead@example.test" }

describe("channel selector availability", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, "log").mockImplementation(() => {})
    mockSite = null
    mockSingle.mockResolvedValue({ data: { channel: "whatsapp", custom_data: {} }, error: null })
    mockEq.mockReturnValue({ single: mockSingle })
    mockSelect.mockReturnValue({ eq: mockEq })
    mockUpdate.mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null }) })
  })
  afterEach(() => jest.restoreAllMocks())

  it.each([{ enabled: false }, { license_suspended: true }, { _license: { manually_disabled: true } },
    { status: "disabled", enabled: false, license_suspended: false, _license: { manually_disabled: true } }])("never resurrects a selected unavailable channel: %p", flags => {
    mockSite = { settings: { channels: { connections: [{ type: "whatsapp", status: "connected", ...flags }] } } }
    const { result } = renderHook(() => useChannelSelector({ leadData, defaultChannel: "whatsapp" }))
    expect(result.current.selectedChannel).toBe("whatsapp")
    expect(result.current.availableChannels).toEqual(["web"])
    act(() => { result.current.setSelectedChannel("whatsapp") })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("retains the stored conversation channel as history, not as availability", async () => {
    mockSite = { settings: { channels: { connections: [{ type: "whatsapp", status: "connected", _license: { manually_disabled: true } }] } } }
    const { result } = renderHook(() => useChannelSelector({ conversationId: "conversation", leadData }))
    await waitFor(() => expect(result.current.selectedChannel).toBe("whatsapp"))
    expect(result.current.availableChannels).toEqual(["web"])
    await act(async () => result.current.setSelectedChannel("web"))
    expect(result.current.selectedChannel).toBe("web")
    const reads = mockSingle.mock.calls.length
    await act(async () => result.current.setSelectedChannel("whatsapp"))
    expect(result.current.selectedChannel).toBe("web")
    expect(mockSingle).toHaveBeenCalledTimes(reads)
    expect(mockUpdate).toHaveBeenCalledTimes(1)
  })

  it('blocks sends while the authoritative channel loads after switching conversations', async () => {
    const { result, rerender } = renderHook(({ conversationId }) => useChannelSelector({ conversationId, leadData }), {
      initialProps: { conversationId: 'first' },
    })
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(false))
    let resolve!: (value: unknown) => void
    mockSingle.mockReturnValueOnce(new Promise(done => { resolve = done }))
    rerender({ conversationId: 'second' })
    expect(result.current.isUpdatingChannel).toBe(true)
    await act(async () => { resolve({ data: { channel: 'email' }, error: null }) })
    expect(result.current.selectedChannel).toBe('email')
    expect(result.current.isUpdatingChannel).toBe(false)
  })

  it('uses the verified channel for the current thread without a duplicate read', async () => {
    mockSite = { settings: { channels: { connections: [
      { type: 'whatsapp', status: 'connected' }, { type: 'email', status: 'connected' },
    ] } } }
    const { result, rerender } = renderHook(({ conversationId, verifiedChannel }) =>
      useChannelSelector({ conversationId, verifiedChannel, leadData }), {
      initialProps: { conversationId: 'email-thread', verifiedChannel: 'email' },
    })
    expect(result.current.selectedChannel).toBe('email')
    expect(result.current.availableChannels).toContain('whatsapp')
    expect(result.current.isUpdatingChannel).toBe(false)
    rerender({ conversationId: 'whatsapp-thread', verifiedChannel: 'whatsapp' })
    expect(result.current.selectedChannel).toBe('whatsapp')
    expect(result.current.isUpdatingChannel).toBe(false)
    expect(mockSelect).not.toHaveBeenCalled()
  })

  it.each(['error', 'exception', 'missing'])('recovers a failed channel load (%s) through explicit retry', async failure => {
    if (failure === 'exception') mockSingle.mockRejectedValueOnce(new Error('offline'))
    else mockSingle.mockResolvedValueOnce({ data: null, error: failure === 'error' ? { message: 'offline' } : null })
    const { result } = renderHook(() => useChannelSelector({ conversationId: 'conversation', leadData }))
    await waitFor(() => expect(result.current.channelLoadError).toContain('Retry'))
    expect(result.current.isUpdatingChannel).toBe(true)
    await act(async () => result.current.retryChannelLoad?.())
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(false))
    expect(result.current.channelLoadError).toBeUndefined()
    expect(result.current.selectedChannel).toBe('whatsapp')
  })

  it.each(['fetch', 'update'])('releases A when navigating to B during its channel %s', async stage => {
    const { result, rerender } = renderHook(({ conversationId }) => useChannelSelector({ conversationId, leadData }), {
      initialProps: { conversationId: 'A' },
    })
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(false))
    let resolve!: (value: unknown) => void
    const delayed = new Promise(done => { resolve = done })
    if (stage === 'fetch') mockSingle.mockReturnValueOnce(delayed)
    else mockUpdate.mockReturnValueOnce({ eq: () => delayed })
    let operation: unknown
    act(() => { operation = result.current.setSelectedChannel('web') })
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(true))
    if (stage === 'update') await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    rerender({ conversationId: 'B' })
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(false))
    await act(async () => { resolve({ data: { custom_data: {} }, error: null }); await operation })
    rerender({ conversationId: 'A' })
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(false))
  })

  it('completion of A cannot clear B newer in-flight channel update', async () => {
    const { result, rerender } = renderHook(({ conversationId }) => useChannelSelector({ conversationId, leadData }), {
      initialProps: { conversationId: 'A' },
    })
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(false))
    let resolveA!: (value: unknown) => void
    let resolveB!: (value: unknown) => void
    mockUpdate.mockReturnValueOnce({ eq: () => new Promise(done => { resolveA = done }) })
    let operationA: unknown
    act(() => { operationA = result.current.setSelectedChannel('web') })
    await waitFor(() => expect(resolveA).toBeDefined())
    rerender({ conversationId: 'B' })
    await waitFor(() => expect(result.current.isUpdatingChannel).toBe(false))
    mockUpdate.mockReturnValueOnce({ eq: () => new Promise(done => { resolveB = done }) })
    let operationB: unknown
    act(() => { operationB = result.current.setSelectedChannel('web') })
    await waitFor(() => expect(resolveB).toBeDefined())
    await act(async () => { resolveA({ error: null }); await operationA })
    expect(result.current.isUpdatingChannel).toBe(true)
    await act(async () => { resolveB({ error: null }); await operationB })
    expect(result.current.isUpdatingChannel).toBe(false)
    expect(result.current.selectedChannel).toBe('web')
  })

  it("responds to manual disablement and explicit reactivation without altering historical selection", () => {
    mockSite = { settings: { channels: { connections: [{ type: "voice", status: "synced" }] } } }
    const { result, rerender } = renderHook(() => useChannelSelector({ leadData, defaultChannel: "voice" }))
    expect(result.current.availableChannels).toEqual(["web", "voice"])
    mockSite = { settings: { channels: { connections: [{ type: "voice", status: "synced", _license: { manually_disabled: true } }] } } }
    rerender()
    expect(result.current.selectedChannel).toBe("voice")
    expect(result.current.availableChannels).toEqual(["web"])
    mockSite = { settings: { channels: { connections: [{ type: "voice", status: "connected", enabled: true, _license: { manually_disabled: false } }] } } }
    rerender()
    expect(result.current.availableChannels).toEqual(["web", "voice"])
  })

  it("offers only web for agent-only conversations regardless of selection", () => {
    mockSite = { settings: { channels: { connections: [{ type: "email", status: "connected" }] } } }
    const { result } = renderHook(() => useChannelSelector({ leadData, defaultChannel: "email", isAgentOnlyConversation: true }))
    expect(result.current.availableChannels).toEqual(["web"])
  })

  it("still requires contact data and an active connection, not merely a default channel", () => {
    mockSite = { settings: { channels: { connections: [{ type: "whatsapp", status: "connected" }] } } }
    const { result } = renderHook(() => useChannelSelector({ leadData: { id: "lead" }, defaultChannel: "whatsapp" }))
    expect(result.current.availableChannels).toEqual(["web"])
  })

  it('displays configured but ineligible channels and refuses their updates until the recipient is fixed', async () => {
    mockSite = { settings: { channels: { connections: [{ type: 'whatsapp', status: 'connected' }, { type: 'email', status: 'connected' }] } } }
    const committed = jest.fn()
    const { result, rerender } = renderHook(({ phone }) => useChannelSelector({ leadData: { ...leadData, phone }, onChannelCommitted: committed }),
      { initialProps: { phone: '4155550100' } })
    expect(result.current.displayChannels).toContain('whatsapp'); expect(result.current.availableChannels).toEqual(['web','email'])
    await act(async () => result.current.setSelectedChannel('whatsapp'))
    expect(result.current.selectedChannel).toBe('web'); expect(mockUpdate).not.toHaveBeenCalled(); expect(committed).not.toHaveBeenCalled()
    rerender({ phone: '+14155550100' }); expect(result.current.availableChannels).toContain('whatsapp')
  })
})