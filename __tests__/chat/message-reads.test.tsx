import React from 'react'
import { act, configure, renderHook } from '@testing-library/react'
import type { ChatMessage } from '@/app/types/chat'
import { SWRConfig } from 'swr'
import { useChatMessages } from '@/app/hooks/useChatMessages'
import { getConversationMessages } from '@/app/services/getConversationMessages.client'
import { createClient } from '@/lib/supabase/client'
import { ChatMessageReadCancelled, createChatMessageRead } from '@/app/hooks/chat-message-read'

jest.mock('@/app/services/getConversationMessages.client', () => ({ getConversationMessages: jest.fn() }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
let mockUserId = 'reader-1'
jest.mock('@/app/components/auth/auth-provider', () => ({ useAuthContext: () => ({ user: { id: mockUserId } }) }))
jest.mock('@/app/hooks/useApiRequestTracker', () => ({ useApiRequestTracker: () => ({ hasActiveChatRequest: () => false }) }))

const message: ChatMessage = { id: 'message-1', role: 'user', text: 'Loaded history', timestamp: new Date(0) }
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
let callbacks: Array<(payload: unknown) => void>
let channels: Array<{ unsubscribe: jest.Mock }>
const flush = async (ms = 0) => { await act(async () => { await jest.advanceTimersByTimeAsync(ms) }) }
const mount = (conversation = 'conversation-1') => {
  const cache = new Map()
  const wrapper = ({ children }: { children: React.ReactNode }) => <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>{children}</SWRConfig>
  return renderHook(({ id }) => useChatMessages(id, 'agent', 'Agent', false), { initialProps: { id: conversation }, wrapper })
}
beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  mockUserId = 'reader-1'
  callbacks = []
  channels = []
  jest.mocked(createClient).mockReturnValue({
    realtime: { isConnected: () => true },
    channel: jest.fn(() => {
      const channel: { on: jest.Mock; subscribe: jest.Mock; unsubscribe: jest.Mock } = {
        on: jest.fn((_type, _filter, callback) => { callbacks.push(callback); return channel }),
        subscribe: jest.fn(callback => { callback('SUBSCRIBED'); return channel }),
        unsubscribe: jest.fn(),
      }
      channels.push(channel)
      return channel
    }),
  } as unknown as ReturnType<typeof createClient>)
})
afterEach(() => { configure({ reactStrictMode: false }); jest.useRealTimers() })

it('keeps loaded SWR history when a refresh rejects instead of clearing the window', async () => {
  jest.mocked(getConversationMessages).mockResolvedValueOnce([message])
    .mockRejectedValueOnce(Object.assign(new Error('Unable to load conversation messages'), { code: '42501' }))
  const hook = mount()
  await flush()
  expect(getConversationMessages).toHaveBeenCalledTimes(1)
  expect(hook.result.current.chatMessages[0].text).toBe('Loaded history')
  // SWR retains the rejected fetch as its error state; bound mutate itself resolves.
  await act(async () => { await hook.result.current.syncMessages() })
  expect(hook.result.current.messageReadError).toMatchObject({ code: '42501' })
  expect(hook.result.current.chatMessages[0].text).toBe('Loaded history')
  hook.unmount()
})

it('coalesces slow event and focus bursts into one read plus one completion-aware follow-up', async () => {
  const slow = deferred<ChatMessage[]>()
  jest.mocked(getConversationMessages).mockResolvedValueOnce([message])
    .mockReturnValueOnce(slow.promise).mockResolvedValue([message])
  const hook = mount()
  await flush()
  callbacks[0]({ eventType: 'INSERT' })
  await flush(300)
  expect(getConversationMessages).toHaveBeenCalledTimes(2)
  for (let index = 0; index < 20; index++) {
    callbacks[0]({ eventType: 'UPDATE' })
    window.dispatchEvent(new Event('focus'))
  }
  await flush(1000)
  expect(getConversationMessages).toHaveBeenCalledTimes(2)
  await act(async () => { slow.resolve([message]); await slow.promise })
  await flush()
  expect(getConversationMessages).toHaveBeenCalledTimes(3)
  hook.unmount()
  expect(channels[0].unsubscribe).toHaveBeenCalledTimes(1)
  await flush(3000) // Allow SWR's own short-lived dedupe cleanup timers to settle.
  expect(jest.getTimerCount()).toBe(0)
})

it('aborts stale reads and blocks old subscriptions and saved callbacks after identity changes', async () => {
  const old = deferred<ChatMessage[]>()
  jest.mocked(getConversationMessages).mockReturnValueOnce(old.promise).mockResolvedValue([])
  const hook = mount()
  await flush()
  const oldSignal = jest.mocked(getConversationMessages).mock.calls[0][1]?.signal
  const oldSync = hook.result.current.syncMessages
  mockUserId = 'reader-2'
  hook.rerender({ id: 'conversation-1' })
  await flush()
  expect(oldSignal?.aborted).toBe(true)
  expect(channels[0].unsubscribe).toHaveBeenCalledTimes(1)
  callbacks[0]({ eventType: 'INSERT' })
  await oldSync()
  await flush(1000)
  expect(getConversationMessages).toHaveBeenCalledTimes(2)
  await act(async () => { old.resolve([message]); await old.promise })
  expect(hook.result.current.chatMessages).toEqual([])
  hook.unmount()
})

it('StrictMode effect replay leaves the single startup read usable', async () => {
  const history = deferred<ChatMessage[]>()
  jest.mocked(getConversationMessages).mockReturnValue(history.promise)
  configure({ reactStrictMode: true })
  const hook = mount()
  await flush()
  expect(channels).toHaveLength(2)
  expect(getConversationMessages).toHaveBeenCalledTimes(1)
  expect(jest.mocked(getConversationMessages).mock.calls[0][1]?.signal?.aborted).toBe(false)
  await act(async () => { history.resolve([message]) })
  expect(hook.result.current.chatMessages).toEqual([message])
  expect(hook.result.current.messageReadError).toBeUndefined()
  hook.unmount()
})

it.each(['resolve', 'reject'])('refreshes returning A after its cancelled transport settles (%s)', async settlement => {
  const old = deferred<ChatMessage[]>()
  const fresh = deferred<ChatMessage[]>()
  const read = jest.mocked(getConversationMessages)
  read.mockResolvedValueOnce([message]).mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce([]).mockReturnValueOnce(fresh.promise)
  const hook = mount('A')
  await flush()
  const previous = hook.result.current
  act(() => { void previous.syncMessages() })
  await flush()
  hook.rerender({ id: 'B' })
  await flush()
  expect(read.mock.calls[1][1]?.signal?.aborted).toBe(true)
  hook.rerender({ id: 'A' })
  await flush(20)
  expect(read.mock.calls.map(([id]) => id)).toEqual(['A', 'A', 'B'])
  expect(hook.result.current.chatMessages).toEqual([message])
  expect(hook.result.current.isLoadingMessages).toBe(false)
  await act(async () => {
    if (settlement === 'resolve') old.resolve([])
    else old.reject(Object.assign(new Error('Cancelled'), { code: '57014' }))
  })
  expect(read.mock.calls.map(([id]) => id)).toEqual(['A', 'A', 'B', 'A'])
  expect(read.mock.calls[3][1]?.signal?.aborted).toBe(false)
  expect(hook.result.current.isValidatingMessages).toBe(true)
  expect(hook.result.current.messageReadError).toBeUndefined()
  expect(hook.result.current.chatMessages).toEqual([message])
  const latest = { ...message, text: 'Current A' }
  await act(async () => { fresh.resolve([latest]) })
  await act(async () => {
    previous.setChatMessages([])
    await previous.syncMessages()
    await previous.reloadMessages()
    callbacks[0]({ eventType: 'INSERT' })
  })
  await flush(1000)
  expect(read).toHaveBeenCalledTimes(4)
  expect(hook.result.current.chatMessages).toEqual([latest])
  expect(hook.result.current.isValidatingMessages).toBe(false)
  hook.unmount()
})

it('reports a real service timeout and exposes validation during manual retry', async () => {
  const retry = deferred<ChatMessage[]>()
  const timeout = Object.assign(new Error('Unable to load conversation messages'), { code: '57014' })
  jest.mocked(getConversationMessages).mockRejectedValueOnce(timeout).mockReturnValueOnce(retry.promise)
  const hook = mount()
  await flush()
  expect(hook.result.current.messageReadError).toBe(timeout)
  expect(hook.result.current.isValidatingMessages).toBe(false)
  act(() => { void hook.result.current.syncMessages() })
  await flush()
  expect(hook.result.current.isValidatingMessages).toBe(true)
  await act(async () => { retry.resolve([message]) })
  expect(hook.result.current.isValidatingMessages).toBe(false)
  expect(hook.result.current.messageReadError).toBeUndefined()
  hook.unmount()
})

it('does not report an abort that settled while away as a failed read on return', async () => {
  const old = deferred<ChatMessage[]>()
  const fresh = deferred<ChatMessage[]>()
  jest.mocked(getConversationMessages).mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce([]).mockReturnValueOnce(fresh.promise)
  const hook = mount('A')
  await flush()
  hook.rerender({ id: 'B' })
  await flush()
  await act(async () => { old.reject(Object.assign(new Error('Cancelled'), { code: '57014' })) })
  hook.rerender({ id: 'A' })
  await flush()
  expect(hook.result.current.messageReadError).toBeUndefined()
  expect(hook.result.current.isValidatingMessages).toBe(true)
  const denied = Object.assign(new Error('Unavailable'), { code: '42501' })
  await act(async () => { fresh.reject(denied) })
  expect(hook.result.current.messageReadError).toBe(denied)
  await flush(60_000)
  expect(getConversationMessages).toHaveBeenCalledTimes(3)
  hook.unmount()
})

it('singleflight retains the physical promise even after cancellation', async () => {
  const slow = deferred<string>()
  const read = jest.fn(() => slow.promise)
  const owner = createChatMessageRead(read)
  const release = owner.retain()
  const first = owner.read()
  release()
  await Promise.resolve()
  expect(owner.read()).toBe(first)
  expect(read).toHaveBeenCalledTimes(1)
  slow.resolve('settled')
  await expect(first).rejects.toBeInstanceOf(ChatMessageReadCancelled)
  expect(owner.read()).not.toBe(first)
})