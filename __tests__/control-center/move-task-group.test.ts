/** @jest-environment node */
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { moveTaskGroup } from '@/app/control-center/move-task-group'
import type { TaskMoveField } from '@/app/control-center/task-move-fields'

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('server-only', () => ({}))

const site = '00000000-0000-4000-8000-000000000001', task = '00000000-0000-4000-8000-000000000002'
const relation = '00000000-0000-4000-8000-000000000003'

function db({ allowed = true, demo = false, saved = true, available = true } = {}) {
  const query = { select: jest.fn().mockReturnThis(), update: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: available ? { id: relation } : null }),
    single: jest.fn().mockResolvedValue({ data: saved ? { id: task } : null }) }
  const client = { from: jest.fn(() => query), _isDemo: demo, auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'actor' } } }) },
    rpc: jest.fn().mockResolvedValue({ data: allowed, error: null }) }
  jest.mocked(createClient).mockResolvedValue(client)
  return { client, query }
}

beforeEach(() => jest.clearAllMocks())

it.each([['stage', 'awareness', 'decision'], ['type', 'email', 'website_visit']] as const)(
  'updates only %s on the authorized task while its original value still matches', async (field, source, target) => {
    const { client, query } = db()
    await moveTaskGroup(site, task, field, source, target)
    expect(client.rpc.mock.calls).toEqual([['user_can', { p_site_id: site, p_command: 'update' }]])
    expect(client.from.mock.calls).toEqual([['tasks']])
    expect(query.update).toHaveBeenCalledWith({ [field]: target, updated_at: expect.any(String) })
    expect(query.eq.mock.calls).toEqual([['site_id', site], ['id', task], [field, source]])
    expect(jest.mocked(revalidatePath).mock.calls).toEqual([['/control-center'], [`/control-center/${task}`]])
  })

it.each(['assignee', 'lead_id'] as const)('validates the related %s in the current workspace before assigning from SQL NULL', async field => {
  const { client, query } = db()
  await moveTaskGroup(site, task, field, null, relation)
  const lead = field === 'lead_id'
  expect(client.from.mock.calls).toEqual([[lead ? 'leads' : 'site_members'], ['tasks']])
  expect(query.eq.mock.calls).toEqual([['site_id', site], [lead ? 'id' : 'user_id', relation],
    ...(lead ? [] : [['status', 'active'], ['license_suspended', false], ['manually_disabled', false]]),
    ['site_id', site], ['id', task]])
  expect(query.is).toHaveBeenCalledWith(field, null)
  expect(query.update).toHaveBeenCalledWith({ [field]: relation, updated_at: expect.any(String) })
})

it('clears a nullable relation via compare-and-set, without creating a relation', async () => {
  const { client, query } = db()
  await moveTaskGroup(site, task, 'lead_id', relation, null)
  expect(client.from.mock.calls).toEqual([['tasks']])
  expect(query.eq).toHaveBeenCalledWith('lead_id', relation)
  expect(query.update).toHaveBeenCalledWith({ lead_id: null, updated_at: expect.any(String) })
})

it.each(['assignee', 'lead_id'] as const)('does not assign a hidden, inactive or foreign %s', async field => {
  const { query } = db({ available: false })
  await expect(moveTaskGroup(site, task, field, null, relation)).rejects.toThrow('unavailable')
  expect(query.update).not.toHaveBeenCalled()
  expect(revalidatePath).not.toHaveBeenCalled()
})

it.each([['stage', 'awareness', null], ['stage', 'decision', 'decision'], ['type', 'email', 'website visit'],
  ['type', 'custom-workflow', 'call'], ['lead_id', null, 'Caption'], ['status', 'pending', 'completed'],
  ['category_id', null, relation], ['__proto__', null, relation]] as const)('rejects invalid %s moves (%s -> %s) without writing', async (field, source, target) => {
  await expect(moveTaskGroup(site, task, field as TaskMoveField, source, target)).rejects.toThrow()
  expect(createClient).not.toHaveBeenCalled()
})

it('rejects a task that is stale or no longer visible without claiming a save', async () => {
  db({ saved: false })
  await expect(moveTaskGroup(site, task, 'type', 'email', 'call')).rejects.toThrow('changed')
  expect(revalidatePath).not.toHaveBeenCalled()
})

it.each([{ allowed: false }, { demo: true }])('does not write for a missing permission or demo session', async flags => {
  const { client } = db(flags)
  await expect(moveTaskGroup(site, task, 'stage', 'awareness', 'decision')).rejects.toThrow()
  expect(client.from).not.toHaveBeenCalled()
})