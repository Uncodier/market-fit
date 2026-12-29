import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { useControlCenterPage } from '@/app/control-center/hooks/useControlCenterPage'
import { useSite } from '@/app/context/SiteContext'
import { siteMembersService } from '@/app/services/site-members-service'
import { createClient } from '@/utils/supabase/client'

jest.mock('@/app/context/SiteContext', () => ({ useSite: jest.fn() }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ isLayoutCollapsed: false }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/hooks/use-command-k', () => ({ useCommandK: jest.fn() }))
jest.mock('@/lib/navigation/navigation-helpers', () => ({ navigateToTask: jest.fn() }))
jest.mock('@/app/services/user-service', () => ({ getUserData: jest.fn() }))
jest.mock('@/app/services/site-members-service', () => ({ siteMembersService: { getAssigneeOptions: jest.fn() } }))
jest.mock('@/utils/supabase/client', () => ({ createClient: jest.fn() }))

type Option = { id: string; name: string }
const leadFor = (site: string): Option => ({ id: `lead-${site}`, name: `Lead at ${site}` })
const memberFor = (site: string): Option => ({ id: `member-${site}`, name: `Member at ${site}` })
const memberOptions = jest.mocked(siteMembersService.getAssigneeOptions)

function setSiteFixture(id: string | null) {
  jest.mocked(useSite).mockReturnValue({ currentSite: id ? { id } : null } as ReturnType<typeof useSite>)
}

function mountPage(readLeads: (site: string) => Promise<Option[]> = async id => [leadFor(id)]) {
  const reads = { leads: [] as string[], tasks: [] as string[], categories: [] as string[] }
  const gte = jest.fn()
  const lt = jest.fn()
  const range = jest.fn()
  const from = (table: keyof typeof reads) => {
    let siteId = ''
    let status = ''
    let bounded = false
    let nextPage = false
    const query = {
      select: () => query,
      eq(column: string, value: string) {
        if (column === 'site_id') siteId = value
        if (column === 'status') status = value
        return query
      },
      order: () => query,
      gte(column: string, value: string) { bounded = true; gte(column, value); return query },
      lt(column: string, value: string) { lt(column, value); return query },
      range(start: number, end: number) { nextPage = true; range(start, end); return query },
      limit: () => query,
      then(resolve: (response: { data: unknown[]; count?: number; error: null }) => unknown) {
        reads[table].push(siteId)
        if (table === 'leads') return readLeads(siteId).then(data => resolve({ data, error: null }))
        if (bounded && status === 'pending') {
          const data = [{ id: nextPage ? 'last' : 'in-range', status, assignee: memberFor(siteId).id }]
          return resolve({ data, count: 51, error: null })
        }
        const data = table === 'tasks' && status === 'pending' ? [
          { id: 'match', status, lead_id: leadFor(siteId).id, assignee: memberFor(siteId).id },
          { id: 'other', status, lead_id: null, assignee: null },
        ] : []
        return resolve({ data, count: data.length, error: null })
      },
    }
    return query
  }
  jest.mocked(createClient).mockReturnValue({ from } as unknown as ReturnType<typeof createClient>)
  const config = { provider: () => new Map(), keepPreviousData: true, shouldRetryOnError: false }
  function Wrapper({ children }: { children: ReactNode }) {
    return <SWRConfig value={config}>{children}</SWRConfig>
  }
  return { ...renderHook(() => useControlCenterPage(), { wrapper: Wrapper }), reads, gte, lt, range }
}

function deferredOptions() {
  let finish!: (rows: Option[]) => void
  const promise = new Promise<Option[]>(resolve => { finish = resolve })
  return { promise, finish }
}

beforeEach(() => {
  jest.clearAllMocks()
  setSiteFixture('a')
  memberOptions.mockImplementation(async id => [memberFor(id)])
})

it('loads tasks and categories on mount, but waits for the filter dialog before either option read', async () => {
  const { result, reads } = mountPage()
  await waitFor(() => expect(result.current.filteredTasks).toHaveLength(2))
  expect(reads.tasks).toHaveLength(5)
  expect(reads.categories).toEqual(['a'])
  expect(reads.leads).toEqual([])
  expect(memberOptions).not.toHaveBeenCalled()

  act(() => result.current.setIsFilterModalOpen(true))
  await waitFor(() => {
    expect(result.current.leads).toEqual([leadFor('a')])
    expect(result.current.users).toEqual([memberFor('a')])
  })
  expect(reads.leads).toEqual(['a'])
  expect(memberOptions.mock.calls).toEqual([['a']])

  const selected = { ...result.current.filters, leadId: [leadFor('a').id], assigneeId: [memberFor('a').id] }
  act(() => {
    result.current.setFilters(selected)
    result.current.setIsFilterModalOpen(false)
  })
  expect(result.current.filters).toEqual(selected)
  expect(result.current.filteredTasks.map(task => task.id)).toEqual(['match'])
  expect(result.current.getTotalActiveFilters()).toBe(2)
  act(() => result.current.setIsFilterModalOpen(true))
  expect(result.current.leads.find(lead => lead.id === selected.leadId[0])?.name).toBe(leadFor('a').name)
  expect(result.current.users.find(user => user.id === selected.assigneeId[0])?.name).toBe(memberFor('a').name)
  expect(result.current.filters).toEqual(selected)
})

it('shares status presets, resets pagination and selection, and clears filters across sites without directory reads', async () => {
  const { result, rerender, reads } = mountPage()
  await waitFor(() => expect(result.current.filteredTasks).toHaveLength(2))
  act(() => {
    result.current.toggleTaskSelection('other')
    result.current.handlePageChange(2)
  })
  act(() => result.current.setFilters({ ...result.current.filters, status: ['failed'], assigneeId: ['member-a'] }))
  expect(result.current.statusFilter).toBe('custom')
  expect(result.current.filteredTasks).toHaveLength(0)
  expect(result.current.selectedTasks.size).toBe(0)
  expect(result.current.currentPage).toBe(1)
  act(() => result.current.setStatusFilter('completed'))
  expect(result.current.filters.status).toEqual(['completed', 'failed', 'canceled'])
  act(() => result.current.setStatusFilter('new'))
  expect(result.current.filteredTasks.map(task => task.id)).toEqual(['match'])
  expect(result.current.filters.status).toEqual(['pending'])
  setSiteFixture('b')
  rerender()
  await waitFor(() => expect(result.current.filteredTasks).toHaveLength(2))
  expect(result.current.getTotalActiveFilters()).toBe(0)
  expect(reads.leads).toEqual([])
  expect(memberOptions).not.toHaveBeenCalled()
})

it('queries whole local due dates before pagination, scopes totals and restores the all-time cache on clear', async () => {
  const { result, gte, lt, range } = mountPage()
  await waitFor(() => expect(result.current.tasks).toHaveLength(2))
  expect(gte).not.toHaveBeenCalled()
  const dueDate = { startDate: new Date(2026, 2, 7, 10), endDate: new Date(2026, 2, 8, 17), preset: 'custom' as const }
  act(() => result.current.setFilters({ ...result.current.filters, dueDate, assigneeId: ['member-a'] }))
  await waitFor(() => expect(result.current.totalCounts.pending).toBe(51))
  expect(result.current.listEmpty).toBeUndefined()
  expect(result.current.filteredTasks.map(task => task.id)).toEqual(['in-range'])
  expect(result.current.getTotalActiveFilters()).toBe(2)
  expect(gte).toHaveBeenCalledTimes(5)
  await act(async () => result.current.handleLoadMoreKanban('pending'))
  expect(range).toHaveBeenCalledWith(50, 99)
  expect(gte.mock.calls).toEqual(Array(6).fill(['scheduled_date', new Date(2026, 2, 7).toISOString()]))
  expect(lt.mock.calls).toEqual(Array(6).fill(['scheduled_date', new Date(2026, 2, 9).toISOString()]))
  expect(result.current.filteredTasks.map(task => task.id)).toEqual(['in-range', 'last'])
  expect(result.current.kanbanPagination.pending).toMatchObject({ page: 2, hasMore: false })
  act(() => result.current.resetFilters())
  await waitFor(() => expect(result.current.totalCounts.pending).toBe(2))
  expect(result.current.kanbanPagination.pending.page).toBe(1)
  expect(result.current.getTotalActiveFilters()).toBe(0)
  expect(result.current.filteredTasks.map(task => task.id)).toEqual(['match', 'other'])
})

it('does not start option reads on a closed site switch or without a site', async () => {
  const { result, rerender, reads } = mountPage()
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  setSiteFixture('b')
  rerender()
  await waitFor(() => expect(reads.tasks.filter(id => id === 'b')).toHaveLength(5))
  setSiteFixture(null)
  rerender()
  act(() => result.current.setIsFilterModalOpen(true))
  expect(reads.leads).toEqual([])
  expect(memberOptions).not.toHaveBeenCalled()
  setSiteFixture('c')
  rerender()
  await waitFor(() => expect(result.current.leads).toEqual([leadFor('c')]))
  expect(reads.leads).toEqual(['c'])
  expect(memberOptions.mock.calls).toEqual([['c']])
})

it('never renders prior-site options or a late response into an open dialog on another site', async () => {
  const slowLeads = deferredOptions()
  const slowMembers = deferredOptions()
  memberOptions.mockImplementation(async site => site === 'b' ? slowMembers.promise : [memberFor(site)])
  const { result, rerender, reads } = mountPage(async site => site === 'b' ? slowLeads.promise : [leadFor(site)])
  act(() => result.current.setIsFilterModalOpen(true))
  await waitFor(() => {
    expect(result.current.leads).toEqual([leadFor('a')])
    expect(result.current.users).toEqual([memberFor('a')])
  })
  setSiteFixture('b')
  rerender()
  expect(result.current.leads).toEqual([])
  expect(result.current.users).toEqual([])
  await waitFor(() => expect(reads.leads).toContain('b'))
  setSiteFixture('c')
  rerender()
  await waitFor(() => {
    expect(result.current.leads).toEqual([leadFor('c')])
    expect(result.current.users).toEqual([memberFor('c')])
  })
  await act(async () => {
    slowLeads.finish([leadFor('b')])
    slowMembers.finish([memberFor('b')])
  })
  expect(result.current.leads).toEqual([leadFor('c')])
  expect(result.current.users).toEqual([memberFor('c')])
})