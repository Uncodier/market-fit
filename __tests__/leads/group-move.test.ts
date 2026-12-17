import { groupCollection, getGroupMoveTarget } from '@/lib/collections/grouping'
import { leadGroupMoves } from '@/app/leads/lead-group-moves'
import { updateLead } from '@/app/leads/actions'
import type { Lead } from '@/app/leads/types'

jest.mock('@/app/leads/actions', () => ({ updateLead: jest.fn() }))

const site = '00000000-0000-4000-8000-000000000001', segment = '00000000-0000-4000-8000-000000000002'
const company = '00000000-0000-4000-8000-000000000003', version = '2026-02-04T03:00:00Z'
const source = { id: 'person', site_id: site, company_id: null, segment_id: null, language: null, origin: null, raw_origin: null,
  updated_at: version, status: 'qualified', address: { city: 'Paris' } } as Lead
const refresh = jest.fn(async () => {})
const moves = leadGroupMoves(site, [{ name: 'Corporate', id: segment }], refresh)
beforeEach(() => { jest.clearAllMocks(); jest.mocked(updateLead).mockResolvedValue({ success: true }) })

it('writes one typed field and the actual version, never the company/segment or normalized origin caption', async () => {
  const target = { ...source, company_id: company, companies: { name: 'Corp' }, segment_id: segment, language: 'de',
    raw_origin: 'lead_generation_workflow', origin: 'Makinari' }
  for (const field of ['company', 'segment', 'origin', 'language'] as const) {
    const move = moves[field]
    const value = getGroupMoveTarget({ key: 'value:caption', label: 'caption', rows: [target] }, move)
    expect(value).toBeDefined()
    await move.save(source, value!)
  }
  expect(jest.mocked(updateLead).mock.calls).toEqual([{ company_id: company }, { segment_id: segment }, { origin: 'lead_generation_workflow' }, { language: 'de' }]
    .map(patch => [{ id: source.id, site_id: site, ...patch }, version]))
  expect(refresh).toHaveBeenCalledTimes(4)
})

it('only clears permitted nullable values; missing/ambiguous/unknown relations and stale or demo sources cannot be inferred', async () => {
  const current = { ...source, segment_id: segment }
  await moves.segment.save(current, segment)
  const { company: relation, segment: segmentMove, language, origin } = moves
  expect(relation.getTarget({ ...source, company: { name: 'Legacy' } })).toBeUndefined()
  expect(segmentMove.getTarget({ ...source, segment_id: company })).toBeUndefined()
  expect(language.getTarget({ ...source, language: 'unknown' })).toBeUndefined()
  expect(origin.canMove?.({ ...source, updated_at: '' })).toBe(false)
  const collisions = groupCollection([{ ...source, origin: 'Makinari', raw_origin: 'lead_generation_workflow' },
    { ...source, origin: 'Makinari', raw_origin: 'Makinari' }], { value: 'origin', label: 'Origin', getValue: row => row.origin })
  expect(getGroupMoveTarget(collisions[0], origin)).toBeUndefined()
  const missing = { rows: [source], label: 'Not set', key: 'missing' }
  expect(getGroupMoveTarget(missing, relation)).toBeUndefined()
  expect(getGroupMoveTarget(missing, segmentMove)).toBeNull()
  await segmentMove.save({ ...source, site_id: 'demo-habituall' }, segment)
  await segmentMove.save({ ...source, site_id: 'foreign' }, segment)
  expect(updateLead).not.toHaveBeenCalled()
  jest.mocked(updateLead).mockResolvedValueOnce({ error: 'conflict' })
  await expect(segmentMove.save(current, null)).rejects.toThrow()
  expect(refresh).not.toHaveBeenCalled()
  await segmentMove.save(current, null)
  expect(updateLead).toHaveBeenLastCalledWith({ id: source.id, site_id: site, segment_id: null }, version)
  expect(refresh).toHaveBeenCalledTimes(1)
})