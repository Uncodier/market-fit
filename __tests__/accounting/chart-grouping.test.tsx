import { fireEvent, render, screen, within } from '@testing-library/react'
import { ChartOfAccountsTable } from '@/app/accounting/components/ChartOfAccountsTable'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import type { AccountingAccount } from '@/app/types'

it('keeps account actions scoped to their row when grouped by active status', () => {
  const accounts: AccountingAccount[] = ['Cash', 'Reserve', 'Retired'].map((label, i) => ({ id: String(i), siteId: 'one',
    code: String(i), key: null, type: 'asset', label, system: i === 0, active: i !== 2, createdAt: '', updatedAt: '' }))
  const toggle = jest.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    render(<LocalizationProvider preferredLocale="en"><ChartOfAccountsTable accounts={accounts} onEdit={jest.fn()} onToggleActive={toggle} /></LocalizationProvider>)
    expect(screen.getByText('Total Assets')).toBeVisible()
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: 'Status' }))
    expect(screen.queryByText('Total Assets')).toBeNull()
    expect(toggle).not.toHaveBeenCalled()
    const row = screen.getByRole('row', { name: /Retired/ })
    fireEvent.click(within(row).getByRole('button', { name: 'Activate' }))
    expect(toggle).toHaveBeenCalledWith(accounts[2])
    expect(within(screen.getByRole('row', { name: /Cash/ })).queryByRole('button', { name: 'Deactivate' })).toBeNull()
  } finally { HTMLElement.prototype.scrollIntoView = original }
})