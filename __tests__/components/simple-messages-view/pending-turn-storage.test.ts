import { bindTurnInstance, forgetTurn, matchesDraft, rememberTurn, restoreTurn, saveTurnClock, turnScope, TURN_TTL_MS } from '@/app/components/simple-messages-view/hooks/pending-turn-storage'

const turn = { scope: turnScope('actor', 'site'), actor: 'actor', siteId: 'site', message: 'private draft text', activity: 'ask', requestId: 'original' }
beforeEach(() => { sessionStorage.clear(); jest.useFakeTimers() })
afterEach(() => jest.useRealTimers())

it('retains only a reference and salted fingerprint across navigation, never another user or tenant', () => {
  rememberTurn({ ...turn, reasoningEffort: 'high' })
  expect(JSON.stringify(sessionStorage)).not.toContain(turn.message)
  expect(restoreTurn('other', 'site')).toBeUndefined()
  expect(restoreTurn('actor', 'other')).toBeUndefined()
  expect(restoreTurn('actor', 'site', 'other')).toBeUndefined()
  const saved = restoreTurn('actor', 'site')!
  expect(matchesDraft(saved, turn.message, 'ask')).toBe(true)
  expect(matchesDraft(saved, 'edited draft', 'ask')).toBe(false)
  bindTurnInstance(saved, 'created-instance')
  const relocated = restoreTurn('actor', 'site', 'created-instance')!
  expect(relocated.requestId).toBe('original')
  expect(relocated.reasoningEffort).toBe('high')
  forgetTurn(relocated)
  expect(restoreTurn('actor', 'site')).toBeUndefined()
})

it('keeps distinct pending sends, removes only the settled ID and never extends TTL just by checking', () => {
  rememberTurn(turn)
  const newer = { ...turn, requestId: 'newer', message: 'different' }
  rememberTurn(newer)
  expect(restoreTurn('actor', 'site')?.requestId).toBe('newer')
  expect(restoreTurn('actor', 'site', undefined, turn)?.requestId).toBe('original')
  forgetTurn(newer)
  expect(restoreTurn('actor', 'site')?.requestId).toBe('original')
  jest.advanceTimersByTime(TURN_TTL_MS + 1)
  expect(restoreTurn('actor', 'site')).toBeUndefined()
})

it('restores elapsed idle time only for the original receipt without extending its TTL', () => {
  const sentAt = Date.now()
  rememberTurn(turn)
  jest.advanceTimersByTime(120_000)
  const progressAt = Date.now()
  saveTurnClock({ ...turn, actor: 'other' }, progressAt)
  expect(restoreTurn('actor', 'site')?.quietSince).toBe(sentAt)
  saveTurnClock(turn, progressAt)
  saveTurnClock(turn, sentAt)
  expect(restoreTurn('actor', 'site')?.quietSince).toBe(progressAt)
  jest.advanceTimersByTime(TURN_TTL_MS - 120_000)
  expect(restoreTurn('actor', 'site')).toBeUndefined()
})