import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { ContractForm } from '@/app/hr/contracts/form'
import { reviseContract } from '@/app/hr/contracts/actions'
import { openEnd, type ContractDetail } from '@/app/hr/contracts/model'

jest.mock('@/app/hr/contracts/actions', () => ({ createContract: jest.fn(), reviseContract: jest.fn() }))
jest.mock('@/app/hr/people-actions', () => ({ findManagers: jest.fn() }))

it('prefills the published terms and publishes a new effective date without changing the employee', async () => {
  const record: ContractDetail = {
    id: '00000000-0000-4000-8000-000000000003', employee_id: '00000000-0000-4000-8000-000000000004',
    employee: 'Jamie Example', contract_type: 'Permanent', starts: '2026-12-01', ends: openEnd,
    basis: 'hourly', rate: 20, status: 'active', multiplier: 1.5, daily: 480, weekly: null, daily_cap: null,
    weekly_cap: null, withholding_pct: 8, contribution_pct: 6, reason: 'Original terms', last_employment_day: null, revisable: true,
  }
  const context = { site: '00000000-0000-4000-8000-000000000001', actor: '00000000-0000-4000-8000-000000000002' }
  const onSaved = jest.fn()
  jest.mocked(reviseContract).mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce('replacement')
  render(<LocalizationProvider preferredLocale="en"><ContractForm context={context} record={record} currency="USD"
    onClose={jest.fn()} onSaved={onSaved} /></LocalizationProvider>)

  const dialog = screen.getByRole('dialog', { name: 'Edit contract' })
  expect(dialog).toHaveTextContent('Jamie Example')
  expect(screen.getByLabelText(/contract rate/i)).toHaveValue(20)
  expect(screen.getByLabelText('First effective date')).toHaveAttribute('min', '2026-12-02')
  fireEvent.change(screen.getByLabelText('First effective date'), { target: { value: '2026-12-10' } })
  fireEvent.change(screen.getByLabelText(/contract rate/i), { target: { value: '25' } })
  fireEvent.change(screen.getByLabelText('Publication reason'), { target: { value: 'Updated terms' } })
  const save = screen.getByRole('button', { name: 'Publish new terms' })
  fireEvent.click(save)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not publish the contract')
  expect(screen.getByLabelText(/contract rate/i)).toHaveValue(25)
  fireEvent.click(save)
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('replacement'))
  expect(reviseContract).toHaveBeenLastCalledWith(context, record.id, expect.objectContaining({
    starts: '2026-12-10', ends: null, rate: 25, reason: 'Updated terms',
  }))
})