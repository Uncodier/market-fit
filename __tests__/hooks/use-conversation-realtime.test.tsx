import { act, renderHook } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { useConversationRealtime } from '@/app/hooks/useConversationRealtime'
import type { ConversationListItem } from '@/app/types/chat'
import type { ConversationListRow } from '@/app/services/conversations/conversation-list-query'

const callbacks: Record<string, (payload: { new?: unknown; old?: unknown }) => void> = {}
const channel = { on: jest.fn(), subscribe: jest.fn() }
const removeChannel = jest.fn()
const mutate = jest.fn()
const from = jest.fn()
const query = { select: jest.fn(), in: jest.fn(), or: jest.fn() }
jest.mock('next/navigation', () => ({ useRouter: jest.fn(() => ({ push: jest.fn() })) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ channel: () => channel, removeChannel, from }) }))
jest.mock('swr', () => ({ useSWRConfig: () => ({ mutate }) }))
jest.mock('@/app/services/user-service', () => ({ getUserData: jest.fn() }))

const row: ConversationListRow = {
  id: 'dm-1', title: 'Instagram direct message', agent_id: null, lead_id: null,
  channel: 'instagram', status: 'active', created_at: '2026-09-30T00:00:00Z', last_message_at: '2026-09-30T01:00:00Z',
  custom_data: { source: 'outstand_dm', participant_display_name: 'Taylor' },
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  jest.mocked(useRouter).mockReturnValue({ ...useRouter(), push: jest.fn() })
  channel.on.mockImplementation((_type, filter, callback) => { callbacks[filter.event] = callback; return channel })
  channel.subscribe.mockReturnValue(channel)
  from.mockReturnValue(query)
  query.select.mockReturnValue(query)
  query.in.mockResolvedValue({ data: [], error: null })
  // Moderation filters use .in().or(); lead-name lookups stop after .in().
  from.mockImplementation((table: string) => table === 'messages'
    ? { select: () => ({ in: () => ({ or: async () => ({ data: [], error: null }) }) }) }
    : query)
})

afterEach(() => { jest.useRealTimers() })

const flushChanges = () => act(async () => { await jest.advanceTimersByTimeAsync(250) })

async function singleUpsert(event: 'INSERT' | 'UPDATE', newRow: ConversationListRow & { last_message?: string }) {
  callbacks[event]({ new: newRow })
  await flushChanges()
}

it('maps realtime inserts/updates using the same identity rules and revalidates only the selected header', async () => {
  let items: ConversationListItem[] = []
  const updateConversations = jest.fn((update: (previous: ConversationListItem[]) => ConversationListItem[]) => { items = update(items) })
  const { unmount } = renderHook(() => useConversationRealtime({
    siteId: 'site-1', selectedConversationId: row.id, updateConversations, refreshConversations: jest.fn(),
  }))
  await singleUpsert('INSERT', row)
  expect(items[0]).toMatchObject({ title: 'Taylor', participantName: 'Taylor', leadName: undefined })
  expect(mutate).toHaveBeenCalledWith(['lead-data', 'dm-1', 'site-1'])
  items[0].lastMessage = 'Keep preview'
  query.in.mockResolvedValue({ data: [{ id: 'lead-1', name: 'Manual CRM name' }], error: null })
  await singleUpsert('UPDATE', { ...row, title: 'Manual subject', lead_id: 'lead-1' })
  expect(items[0]).toMatchObject({ title: 'Manual subject', participantName: 'Manual CRM name', leadName: 'Manual CRM name', lastMessage: 'Keep preview' })
  await singleUpsert('UPDATE', { ...row, title: 'Manual subject', lead_id: 'lead-1', last_message: 'New preview' })
  expect(items[0].lastMessage).toBe('New preview')
  const until = '2026-11-11T18:00:00Z'
  await singleUpsert('UPDATE', { ...row, automation_paused_until: until, automation_snooze_hours: 2, last_human_reply_at: '2026-11-11T16:00:00Z' })
  expect(items[0]).toMatchObject({ automationPausedUntil: until, automationSnoozeHours: 2, lastHumanReplyAt: '2026-11-11T16:00:00Z' })
  await singleUpsert('UPDATE', { ...row, automation_paused_until: null, automation_snooze_hours: 0 })
  expect(items[0]).toMatchObject({ automationPausedUntil: null, automationSnoozeHours: 0 })
  expect(channel.on.mock.calls.every(call => call[1].filter === 'site_id=eq.site-1')).toBe(true)
  unmount()
  expect(removeChannel).toHaveBeenCalledWith(channel)
  await act(async () => { callbacks.INSERT({ new: { ...row, id: 'after-unmount' } }) })
  expect(items).toHaveLength(1)
})

it('retains truthful unknown identity and removes deleted selected conversations', async () => {
  let items: ConversationListItem[] = []
  const router = { ...useRouter(), push: jest.fn() }
  jest.mocked(useRouter).mockReturnValue(router)
  renderHook(() => useConversationRealtime({
    siteId: 'site-1', selectedConversationId: 'dm-1', refreshConversations: jest.fn(),
    updateConversations: update => { items = update(items) },
  }))
  await singleUpsert('INSERT', { ...row, custom_data: { source: 'outstand_dm', outstand_social_account_id: 'owned' } })
  expect(items[0]).toMatchObject({ title: 'Instagram contact', participantName: 'Instagram contact', leadName: undefined })
  await act(async () => { callbacks.DELETE({ old: { id: 'dm-1' } }) })
  expect(items).toEqual([])
  expect(router.push).toHaveBeenCalledWith('/chat')
})

it('keeps list reads available when realtime setup fails', () => {
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  channel.subscribe.mockImplementationOnce(() => { throw new Error('Realtime unavailable') })
  expect(() => renderHook(() => useConversationRealtime({
    siteId: 'site-1', updateConversations: jest.fn(), refreshConversations: jest.fn(),
  }))).not.toThrow()
  expect(warning).toHaveBeenCalledWith('Conversation realtime is unavailable')
  warning.mockRestore()
})

it('revalidates a filtered resource once for a burst, without publishing unverified rows or leaving a stale timer', async () => {
  const refreshConversations = jest.fn(async () => undefined)
  const refreshPendingTotal = jest.fn(async () => undefined)
  const updateConversations = jest.fn()
  const view = renderHook(() => useConversationRealtime({
    siteId: 'site-1', filtered: true, refreshConversations, refreshPendingTotal, updateConversations,
  }))
  callbacks.INSERT({ new: row })
  callbacks.UPDATE({ new: row })
  await flushChanges()
  expect(refreshConversations).toHaveBeenCalledTimes(1)
  expect(refreshPendingTotal).toHaveBeenCalledTimes(1)
  expect(from).not.toHaveBeenCalled()
  expect(updateConversations).not.toHaveBeenCalled()
  callbacks.INSERT({ new: row })
  view.unmount()
  await flushChanges()
  expect(refreshConversations).toHaveBeenCalledTimes(1)
  expect(refreshPendingTotal).toHaveBeenCalledTimes(1)
})

it('collapses a multi-page burst to one active-page read and one count read on the existing channel', async () => {
  const refreshConversations = jest.fn(async () => undefined)
  const refreshPendingTotal = jest.fn(async () => undefined)
  const updateConversations = jest.fn()
  renderHook(() => useConversationRealtime({
    siteId: 'site-1', selectedConversationId: row.id, updateConversations, refreshConversations, refreshPendingTotal,
  }))
  for (let i = 0; i < 1000; i++) {
    callbacks.UPDATE({ new: { ...row, id: `dm-${i}` } })
    callbacks.DELETE({ old: { id: `deleted-${i}` } })
  }
  callbacks.UPDATE({ new: row })
  await flushChanges()
  expect(channel.subscribe).toHaveBeenCalledTimes(1)
  expect(from).not.toHaveBeenCalled()
  expect(updateConversations).not.toHaveBeenCalled()
  expect(refreshConversations).toHaveBeenCalledTimes(1)
  expect(refreshPendingTotal).toHaveBeenCalledTimes(1)
  expect(mutate).toHaveBeenCalledTimes(1)
  expect(mutate).toHaveBeenCalledWith(['lead-data', row.id, 'site-1'])
})

it('queues a single count follow-up for deletes and archives arriving during a count read', async () => {
  let finish!: () => void
  const refreshPendingTotal = jest.fn(async () => {}).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  renderHook(() => useConversationRealtime({
    siteId: 'site-1', updateConversations: jest.fn(), refreshConversations: jest.fn(), refreshPendingTotal,
  }))
  callbacks.DELETE({ old: { id: row.id } })
  await flushChanges()
  expect(refreshPendingTotal).toHaveBeenCalledTimes(1)
  for (let i = 0; i < 12; i++) callbacks.UPDATE({ new: { ...row, is_archived: true } })
  await flushChanges()
  expect(refreshPendingTotal).toHaveBeenCalledTimes(1)
  finish()
  await flushChanges()
  expect(refreshPendingTotal).toHaveBeenCalledTimes(2)
  expect(from).not.toHaveBeenCalled()
})

it('keeps site-wide work across selection changes but retires old-site callbacks and timers', async () => {
  const refreshConversations = jest.fn(async () => undefined)
  const refreshPendingTotal = jest.fn(async () => undefined)
  const updateConversations = jest.fn()
  const view = renderHook(({ siteId, selectedConversationId }) => useConversationRealtime({
    siteId, selectedConversationId, updateConversations, refreshConversations, refreshPendingTotal,
  }), { initialProps: { siteId: 'site-1', selectedConversationId: row.id } })
  const oldUpdate = callbacks.UPDATE
  oldUpdate({ new: row })
  view.rerender({ siteId: 'site-1', selectedConversationId: 'dm-2' })
  await flushChanges()
  expect(channel.subscribe).toHaveBeenCalledTimes(1)
  expect(mutate).not.toHaveBeenCalled()
  expect(refreshPendingTotal).toHaveBeenCalledTimes(1)
  expect(updateConversations).toHaveBeenCalledTimes(1)

  oldUpdate({ new: row })
  oldUpdate({ new: row })
  view.rerender({ siteId: 'site-2', selectedConversationId: row.id })
  oldUpdate({ new: row })
  await flushChanges()
  expect(refreshPendingTotal).toHaveBeenCalledTimes(1)
  expect(updateConversations).toHaveBeenCalledTimes(1)
  expect(refreshConversations).not.toHaveBeenCalled()
  expect(mutate).not.toHaveBeenCalled()
})