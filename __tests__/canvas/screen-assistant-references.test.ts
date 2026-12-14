import { randomUUID } from 'node:crypto'
import type { ScreenBinding, ScreenEnvelope } from '@/app/components/screen-assistant/contract'
import { turnLocator } from '@/app/components/screen-assistant/turn-reference'
import * as pending from '@/app/components/screen-assistant/pending-turns'

const original = (): { binding: ScreenBinding; envelope: ScreenEnvelope } => {
  const actorId = randomUUID(), siteId = randomUUID(), resourceId = randomUUID()
  return { binding: { actorId, siteId, resourceId, screen: 'canvases' }, envelope: { site_id: siteId, request_id: randomUUID(),
    message: 'private prompt', screen_context: { schema_version: 1, screen_key: 'canvases', resource: { kind: 'canvas', id: resourceId, version: 3 },
      selection: [{ kind: 'layer', id: 'private-selected-object' }], view: { mode: 'design', playhead_ms: 12345 } } } }
}
beforeEach(() => { sessionStorage.clear() })
afterEach(() => { jest.restoreAllMocks() })

test('fresh module with no JS state restores only identifiers from tab storage', () => {
  const { binding, envelope } = original(), locator = turnLocator(envelope)
  pending.rememberTurn(binding, locator)
  jest.isolateModules(() => {
    const fresh = jest.requireActual<typeof pending>('@/app/components/screen-assistant/pending-turns')
    expect(fresh.pendingTurn(binding)).toEqual(locator)
    expect(fresh.pendingTurn({ ...binding, actorId: randomUUID() })).toBeNull()
    expect(fresh.pendingTurn({ ...binding, readOnly: true })).toBeNull()
    expect(JSON.stringify(locator)).not.toMatch(/private prompt|private-selected-object|playhead|12345/)
    expect(() => fresh.rememberTurn(binding, locator)).toThrow(/status check/)
    fresh.settleTurn(binding, { ...locator, ref: { ...locator.ref, request_id: randomUUID() } }); expect(fresh.pendingTurn(binding)).toEqual(locator)
    fresh.settleTurn(binding, locator); expect(fresh.pendingTurn(binding)).toBeNull()
  })
  expect(sessionStorage.length).toBe(0)
})

test('never evicts a live locator to admit the next send and never renews its original lifetime on a check', () => {
  const first = original(), locator = turnLocator(first.envelope), now = Date.now(), clock = jest.spyOn(Date, 'now').mockReturnValue(now)
  pending.rememberTurn(first.binding, locator)
  for (let i = 1; i < 32; i++) { const { binding, envelope } = original(); pending.rememberTurn(binding, turnLocator(envelope)) }
  const next = original(); expect(() => pending.rememberTurn(next.binding, turnLocator(next.envelope))).toThrow(/Too many unconfirmed/)
  expect(pending.pendingTurn(first.binding)).toEqual(locator)
  clock.mockReturnValue(now + 24 * 60 * 60_000)
  expect(pending.pendingTurn(first.binding)).toBeNull(); expect(() => pending.rememberTurn(next.binding, turnLocator(next.envelope))).not.toThrow()
})

test('malformed or mismatched stored identifiers cannot be used for a lookup or interpreted as no pending turn', () => {
  const { binding, envelope } = original(), locator = turnLocator(envelope); pending.rememberTurn(binding, locator)
  const key = sessionStorage.key(0)!, [row] = JSON.parse(sessionStorage.getItem(key)!)
  for (const turn of [{ ...row.turn, ref: { ...row.turn.ref, site_id: randomUUID() } },
    { ...row.turn, ref: { ...row.turn.ref, instance_node_id: randomUUID() } },
    { ...row.turn, ref: { ...row.turn.ref, message: 'not a reference' } },
    { ...row.turn, proof: { ...row.turn.proof, resource: { ...row.turn.proof.resource, id: randomUUID() } } }]) {
    sessionStorage.setItem(key, JSON.stringify([{ ...row, turn }]))
    expect(() => pending.pendingTurn(binding)).toThrow(pending.RecoveryUnavailable)
    expect(() => pending.rememberTurn(binding, locator)).toThrow()
  }
})