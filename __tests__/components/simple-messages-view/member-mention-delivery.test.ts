import { createMentionDelivery } from '@/app/components/simple-messages-view/hooks/deliver-instance-mentions'
import { updateMentionSpans } from '@/app/components/simple-messages-view/components/member-mention-draft'
import { notifyInstanceMention } from '@/lib/robots/instance-members'

const query = { eq: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), maybeSingle: jest.fn() }
const from = jest.fn(() => query)
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from }) }))
jest.mock('@/lib/robots/instance-members', () => ({ notifyInstanceMention: jest.fn() }))
const recipients = [
  { name: 'Alex Kim', userId: 'alex', extendAccess: true },
  { name: 'Joe', userId: 'joe', extendAccess: false },
]

beforeEach(() => { jest.clearAllMocks() })

it('requires one visible persisted user_action for the exact turn; a request UUID is not a message UUID', async () => {
  query.maybeSingle.mockResolvedValue({ data: null })
  const report = jest.fn()
  await createMentionDelivery('site', 'instance', 'request', recipients, report)()
  expect(from).toHaveBeenCalledWith('instance_logs')
  expect(query.eq.mock.calls).toEqual([
    ['site_id', 'site'], ['instance_id', 'instance'], ['log_type', 'user_action'], ['details->>request_id', 'request'],
  ])
  expect(notifyInstanceMention).not.toHaveBeenCalled()
  expect(report).toHaveBeenCalledWith(['Alex Kim', 'Joe'])
})

it('reports individual failures and never redelivers a turn when the terminal event follows admission', async () => {
  query.maybeSingle.mockResolvedValue({ data: { id: 'log' } })
  jest.mocked(notifyInstanceMention).mockRejectedValueOnce(new Error('Revoked')).mockResolvedValueOnce(undefined)
  const report = jest.fn()
  const deliver = createMentionDelivery('site', 'instance', 'request', recipients, report)
  await Promise.all([deliver(), deliver()])
  expect(notifyInstanceMention).toHaveBeenCalledTimes(2)
  expect(notifyInstanceMention).toHaveBeenCalledWith('instance', 'log', 'alex', true)
  expect(notifyInstanceMention).toHaveBeenCalledWith('instance', 'log', 'joe', false)
  expect(report).toHaveBeenCalledWith(['Alex Kim'])
})

it('allows editing around an explicitly selected full name, never reconstituting consent from typed text', () => {
  const span = { ...recipients[0], start: 3 }
  const moved = updateMentionSpans('Hi @Alex Kim ', 'Hello @Alex Kim ', [span])
  expect(moved).toEqual([{ ...span, start: 6 }])
  const removed = updateMentionSpans('Hello @Alex Kim ', 'Hello @Alex Kimmel ', moved)
  expect(removed).toEqual([])
  expect(updateMentionSpans('Hello @Alex Kimmel ', 'Hi @Alex Kim ', removed)).toEqual([])
})

it('drops ambiguous identity when one of two identical display names is deleted', () => {
  const first = { ...recipients[0], start: 0 }
  const second = { ...first, start: 10, userId: 'another-alex' }
  expect(updateMentionSpans('@Alex Kim @Alex Kim ', '@Alex Kim ', [first, second])).toEqual([])
})