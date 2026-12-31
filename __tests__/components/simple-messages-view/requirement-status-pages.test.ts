import { createClient } from '@/lib/supabase/client'
import { readStatusPages, STATUS_PAGE_SIZE } from '@/app/components/simple-messages-view/hooks/useRequirementStatus'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))

const instance = '00000000-0000-4000-8000-000000000008'
const created_at = '2026-12-15T23:45:00.123456+00:00'
const rows = Array.from({ length: STATUS_PAGE_SIZE }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(STATUS_PAGE_SIZE - i).padStart(12, '0')}`, created_at,
}))

function setup() {
  const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), setHeader: jest.fn(),
    order: jest.fn().mockReturnThis(), or: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValueOnce({ data: rows }) }
  jest.mocked(createClient).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof createClient>)
  return query
}

it('pages newest first with a strict tie breaker, preserving older links and chronological display', async () => {
  const q = setup()
  const older = { id: 'old', created_at, preview_url: 'older-preview' }
  q.limit.mockResolvedValueOnce({ data: [older] })
  expect(await readStatusPages(instance, 'site')).toEqual([older, ...rows.slice().reverse()])
  expect(q.or).toHaveBeenCalledWith(`created_at.lt.${created_at},and(created_at.eq.${created_at},id.lt.${rows.at(-1)!.id})`)
  expect(q.order.mock.calls.slice(0, 2)).toEqual([['created_at', { ascending: false }], ['id', { ascending: false }]])
  expect(q.select.mock.calls[1][0]).not.toContain('requirements(')
  expect(q.eq.mock.calls).toEqual([['instance_id', instance], ['site_id', 'site'], ['instance_id', instance], ['site_id', 'site']])
  expect(q.setHeader.mock.calls).toEqual([['x-robot-instance', instance], ['x-robot-instance', instance]])
})

it('does not publish an empty or partial history on a failed or repeated page', async () => {
  const failed = setup()
  failed.limit.mockResolvedValueOnce({ error: { code: '57014' } })
  await expect(readStatusPages(instance, 'site')).rejects.toThrow('Could not load')
  const repeated = setup()
  repeated.limit.mockResolvedValueOnce({ data: rows })
  await expect(readStatusPages(instance, 'site')).rejects.toThrow('did not advance')
  expect(repeated.limit).toHaveBeenCalledTimes(2)
})