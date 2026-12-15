import '@testing-library/jest-dom'
import { randomUUID } from 'node:crypto'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { createClient } from '@/lib/supabase/client'
import { ManualAttendanceDialog } from '@/app/attendance/components/manual-attendance-dialog'
import { createManualAttendance } from '@/app/attendance/manual-actions'
import en from '@/app/context/locales/screens/attendance-home-en.json'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/attendance/manual-actions', () => ({ createManualAttendance: jest.fn() }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: keyof typeof en) => en[key] ?? key }) }))

test('opens the modal, keeps a failed submission editable, and saves a manual punch in UTC', async () => {
  Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: randomUUID })
  const employeeId = '00000000-0000-4000-8000-000000000004'
  const locationId = '00000000-0000-4000-8000-000000000005'
  const scope = { siteId: 'site', actorId: 'admin', branches: [{ id: locationId, name: 'Studio' }] }
  const onSaved = jest.fn()
  const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), or: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(), range: jest.fn().mockResolvedValue({ data: [{ id: employeeId, display_name: 'Sam Lee', employee_number: 'E-04' }] }) }
  jest.mocked(createClient).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof createClient>)
  jest.mocked(createManualAttendance).mockResolvedValueOnce({ data: null, error: 'Conflict' }).mockResolvedValueOnce({ data: employeeId, error: null })
  render(<SWRConfig value={{ provider: () => new Map() }}><ManualAttendanceDialog {...scope} branch="" day="2024-11-06" onSaved={onSaved} /></SWRConfig>)
  expect(createClient).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Add record' }))
  const dialog = screen.getByRole('dialog', { name: 'Add record' })
  const modal = within(dialog)
  const form = dialog.querySelector('[data-slot="dialog-form"]')
  const body = form?.querySelector('[data-slot="dialog-body"]')
  const footer = form?.querySelector('[data-slot="dialog-footer"]')
  expect(dialog.querySelector('[data-slot="dialog-header"]')).toContainElement(modal.getByRole('heading'))
  expect(body?.nextElementSibling).toBe(footer)
  expect(body).toContainElement(modal.getByLabelText('Reason'))
  expect(footer).toContainElement(modal.getByRole('button', { name: 'Save record' }))
  expect(footer).toContainElement(modal.getByRole('button', { name: 'common.cancel' }))
  await modal.findByRole('option', { name: 'Sam Lee · E-04' })
  fireEvent.change(modal.getByLabelText('Employee'), { target: { value: employeeId } })
  fireEvent.change(modal.getByLabelText('Date and time (UTC)'), { target: { value: '2024-11-06T09:15' } })
  fireEvent.change(modal.getByLabelText('Reason'), { target: { value: ' Missed scan ' } })
  fireEvent.click(modal.getByRole('button', { name: 'Save record' }))
  expect(await modal.findByRole('alert')).toHaveTextContent('Could not save')
  expect(createManualAttendance).toHaveBeenCalledTimes(1)
  expect(onSaved).not.toHaveBeenCalled()
  fireEvent.click(modal.getByRole('button', { name: 'Save record' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('2024-11-06', locationId))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(createManualAttendance).toHaveBeenNthCalledWith(1, { siteId: 'site', employeeId, locationId, action: 'in',
    recordedAt: '2024-11-06T09:15:00.000Z', reason: 'Missed scan', requestId: expect.any(String) })
  const [first, retry] = jest.mocked(createManualAttendance).mock.calls
  expect(retry).toEqual(first)
})