import { accounts, entry } from './ui-fixtures'
import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { JournalEntriesClient } from '@/app/accounting/components/JournalEntriesClient'
import { listJournalEntries, updateManualJournalEntry } from '@/app/accounting/entries'
import { getAllAccounts } from '@/app/accounting/chart'

jest.mock('@/app/accounting/chart', () => ({ getAllAccounts: jest.fn() }))
jest.mock('@/app/accounting/entries', () => ({ listJournalEntries: jest.fn(), updateManualJournalEntry: jest.fn() }))
jest.mock('@/app/accounting/ensure', () => ({}))

beforeEach(() => {
  jest.mocked(useSearchParams).mockImplementation(() => new URLSearchParams(window.location.search) as ReturnType<typeof useSearchParams>)
  jest.mocked(getAllAccounts).mockResolvedValue(accounts)
})

it('ignores unknown URL sources and switches the filter without dropping unrelated parameters', async () => {
  window.history.replaceState(null, '', '/accounting/entries?source=constructor&layout=list')
  jest.mocked(listJournalEntries).mockResolvedValue([])
  const view = render(<JournalEntriesClient />)
  expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Payroll' }), { button: 0 })
  expect(window.location.search).toBe('?source=payroll&layout=list')
  view.rerender(<JournalEntriesClient />)
  expect(screen.getByRole('tab', { name: 'Payroll' })).toHaveAttribute('aria-selected', 'true')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'All' }), { button: 0 })
  expect(window.location.search).toBe('?layout=list')
  await screen.findByText('No journal entries', { exact: false })
})

it('opens a posted payroll row from the deep link without editing or sending source identifiers to payroll', async () => {
  window.history.replaceState(null, '', '/accounting/entries?source=payroll')
  const push = jest.fn()
  jest.mocked(useRouter).mockReturnValue({ ...useRouter(), push })
  jest.mocked(listJournalEntries).mockResolvedValue([entry({ source_type: 'payroll', source_id: 'private-id', memo: 'Weekly accrual' })])
  render(<JournalEntriesClient />)

  const row = (await screen.findByText('Weekly accrual')).closest('tr')!
  expect(listJournalEntries).toHaveBeenCalledWith('site-a', expect.any(String), expect.any(String), 'payroll')
  expect(screen.getByRole('tab', { name: 'Payroll' })).toHaveAttribute('aria-selected', 'true')
  expect(within(row).getByText('Payroll')).toBeInTheDocument()
  expect(within(row).queryByRole('button', { name: /^(Delete|Edit)$/ })).not.toBeInTheDocument()
  fireEvent.click(within(row).getByRole('button', { name: 'Open payroll accounting' }))
  expect(push).toHaveBeenLastCalledWith('/payroll/accounting')

  fireEvent.click(within(row).getByRole('button', { name: 'View Journal Entry' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('Payroll')).toBeInTheDocument()
  expect(within(dialog).getByLabelText('Memo')).toBeDisabled()
  expect(within(dialog).queryByRole('button', { name: 'Save Entry' })).not.toBeInTheDocument()
  fireEvent.submit(dialog.querySelector('form')!)
  expect(updateManualJournalEntry).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Open payroll accounting' }))
  expect(push.mock.calls).toEqual([['/payroll/accounting'], ['/payroll/accounting']])
})