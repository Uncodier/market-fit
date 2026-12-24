import { fireEvent, render, screen, within } from '@testing-library/react'
import { PeopleResultsTable } from '@/app/people/people-results-table'
import { usePeopleResultGroups } from '@/app/people/use-people-result-groups'
import type { PeopleWorkspace } from '@/app/people/use-people-workspace'
import type { SavedListMember } from '@/app/people/saved-list-types'
import { leadId, savedMember, siteId } from './saved-list-fixtures'
import { createClient } from '@/lib/supabase/client'
import { LocalizationProvider } from '@/app/context/LocalizationContext'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
const toggleSelection = jest.fn()
function Harness({ members, processing = true, site }: { members: SavedListMember[]; processing?: boolean; site?: string }) {
  const groups = usePeopleResultGroups({ searchResults: members.map(m => m.result), setExpandedGroups: jest.fn() })
  const workspace = { ...groups, error: null, selectedPersonIds: [], currentSite: { id: site }, expandedGroups: {},
    togglePersonSelection: toggleSelection } as unknown as PeopleWorkspace
  return <LocalizationProvider preferredLocale="en"><PeopleResultsTable workspace={workspace}
    processingByPerson={processing ? new Map(members.map(m => [m.personId, m])) : undefined} /></LocalizationProvider>
}
beforeEach(() => jest.clearAllMocks())

it.each([true, false])('distinguishes a personal lead from company contacts (saved list: %s)', async processing => {
  const rpc = jest.fn().mockResolvedValue({ data: [
    { idx: 0, kind: 'person', status: 'lost', amount: 1, lead: leadId },
    { idx: 0, kind: 'contact', status: 'lost', amount: 1, lead: leadId },
    { idx: 0, kind: 'contact', status: 'new', amount: 1, lead: siteId },
  ] })
  ;(createClient as jest.Mock).mockReturnValue({ rpc })
  render(<Harness members={[savedMember()]} processing={processing} site={siteId} />)
  expect(screen.getByRole('table').parentElement).toHaveClass('overflow-auto', 'min-w-0')
  const link = await screen.findByRole('link', { name: 'Lost' })
  expect(link).toHaveAttribute('href', `/leads/${leadId}`)
  expect(link.closest('td')).toHaveTextContent('Alice')
  const company = screen.getByText('Factory').closest('td')!
  expect(company).toHaveTextContent('2 contacts')
  expect(company).toHaveTextContent('1 Lost')
  expect(company).toHaveTextContent('1 New')
  expect(rpc).toHaveBeenCalledWith('finder_lead_summaries', { p_site_id: siteId, p_targets: [{
    person: '42', name: 'Alice', company: 'Factory', organization: 'company-1', linked: processing ? leadId : undefined,
  }] })
  fireEvent.click(link)
  expect(toggleSelection).not.toHaveBeenCalled()
})

it('uses the normal person columns alongside processing, outcome and linked lead', () => {
  render(<Harness members={[savedMember()]} />)
  const headers = screen.getAllByRole('columnheader').map(h => h.textContent)
  expect(headers.slice(1, 8)).toEqual(['Person Name', 'Role Title', 'Company', 'Person Location', 'Processing', 'Outcome', 'Lead'])
  expect(headers).toHaveLength(22)
  const row = screen.getByText('Alice').closest('tr')!
  expect(within(row).getByText('Director')).toBeInTheDocument()
  expect(within(row).getByText('Factory')).toBeInTheDocument()
  expect(within(row).getByText('Completed')).toBeInTheDocument()
  expect(within(row).getByText('Matched')).toBeInTheDocument()
  fireEvent.click(within(row).getByRole('link', { name: 'View lead' }))
  expect(toggleSelection).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Alice'))
  expect(toggleSelection).toHaveBeenCalledWith('42')
})

it('preserves pending, no-match and review states without assuming a lead exists', () => {
  render(<Harness members={[
    { ...savedMember('1', 'Pending person'), processing: 'pending', outcome: null, lead: null },
    { ...savedMember('2', 'No-match person'), outcome: 'no_match', lead: null },
    { ...savedMember('3', 'Review person'), outcome: 'needs_review', lead: null },
  ]} />)
  expect(screen.getByText('Pending')).toBeInTheDocument()
  expect(screen.getByText('No match')).toBeInTheDocument()
  expect(screen.getByText('Needs review')).toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

it('does not add processing columns to an ordinary provider search', () => {
  render(<Harness members={[savedMember()]} processing={false} />)
  expect(screen.getAllByRole('columnheader')).toHaveLength(19)
  expect(screen.queryByRole('columnheader', { name: 'Processing' })).not.toBeInTheDocument()
})

it('groups a result page without losing saved-list processing or changing person selection', () => {
  const members = [savedMember('1', 'Alice'), savedMember('2', 'Bob'), savedMember('3', 'Clara')]
  members[1].result = { ...members[1].result, organization: { ...members[1].result.organization, name: 'Farm' } }
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    render(<Harness members={members} />)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: 'Company' }))
    expect(screen.getByText('Factory · 2')).toBeVisible()
    expect(screen.getByText('Farm · 1')).toBeVisible()
    expect(toggleSelection).not.toHaveBeenCalled()
    const row = screen.getByText('Clara').closest('tr')!
    expect(within(row).getByText('Matched')).toBeVisible()
    fireEvent.click(row)
    expect(toggleSelection).toHaveBeenCalledWith('3')
  } finally { HTMLElement.prototype.scrollIntoView = original }
})