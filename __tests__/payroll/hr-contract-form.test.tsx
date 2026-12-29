import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { ContractForm } from '@/app/hr/contracts/form'
import { ContractFields, readContractFields } from '@/app/hr/contracts/fields'
import { createContract, reviseContract } from '@/app/hr/contracts/actions'
import { openEnd, type ContractDetail } from '@/app/hr/contracts/model'

jest.mock('@/app/hr/contracts/actions', () => ({ createContract: jest.fn(), reviseContract: jest.fn() }))
jest.mock('@/app/hr/people-actions', () => ({ findManagers: jest.fn() }))

it('binds the confirmed employee and accepted offer without a second pick or a silent rate change',async()=>{
  const context={site:'00000000-0000-4000-8000-000000000001',actor:'00000000-0000-4000-8000-000000000002'}
  const hire={employee:'00000000-0000-4000-8000-000000000003',name:'Jamie Example',starts:'2026-12-20',unit:'weekly' as const,rate:700,assign:jest.fn().mockResolvedValue('assignment')}
  const saved=jest.fn()
  render(<LocalizationProvider preferredLocale="en"><ContractForm context={context} currency="USD" hire={hire}
    onSaved={saved} onClose={jest.fn()}/></LocalizationProvider>)
  expect(screen.getByText(/Jamie Example/)).toBeInTheDocument()
  expect(screen.getByLabelText('First effective date')).toHaveValue(hire.starts)
  expect(screen.getByLabelText('Rate unit')).toHaveValue('weekly')
  const rate=screen.getByLabelText(/Contract rate/)
  expect(rate).toHaveValue(700)
  fireEvent.change(screen.getByLabelText(/Contract type/),{target:{value:'Permanent'}})
  fireEvent.change(screen.getByLabelText('Publication reason'),{target:{value:'New hire'}})
  fireEvent.change(rate,{target:{value:'800'}})
  fireEvent.submit(rate.closest('form')!)
  expect(createContract).not.toHaveBeenCalled()
  expect(hire.assign).not.toHaveBeenCalled()
  fireEvent.change(rate,{target:{value:'700'}})
  fireEvent.submit(rate.closest('form')!)
  await waitFor(()=>expect(saved).toHaveBeenCalledWith('assignment'))
  expect(hire.assign).toHaveBeenCalledWith(expect.objectContaining({rate:700,starts:hire.starts}))
  expect(createContract).not.toHaveBeenCalled()
})

it('prefills the published terms and publishes a new effective date without changing the employee', async () => {
  const record: ContractDetail = {
    id: '00000000-0000-4000-8000-000000000003', employee_id: '00000000-0000-4000-8000-000000000004',
    employee: 'Jamie Example', contract_type: 'Permanent', starts: '2026-12-01', ends: openEnd,
    rate_unit: 'hourly', frequency: 'biweekly', pay_lag: 4, attendance_required: true,
    basis: 'hourly', rate: 20, status: 'active', multiplier: 1.5, daily: 480, weekly: null, daily_cap: null,
    weekly_cap: null, withholding_pct: 8, contribution_pct: 6, reason: 'Original terms', last_employment_day: null, revisable: true,
  }
  const context = { site: '00000000-0000-4000-8000-000000000001', actor: '00000000-0000-4000-8000-000000000002' }
  const onSaved = jest.fn()
  jest.mocked(reviseContract).mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce('replacement')
  render(<LocalizationProvider preferredLocale="en"><ContractForm context={context} record={record} currency="USD" focusField="multiplier"
    onClose={jest.fn()} onSaved={onSaved} /></LocalizationProvider>)

  const dialog = screen.getByRole('dialog', { name: 'Edit contract' })
  expect(dialog.querySelector('[name="multiplier"]')).toHaveFocus()
  expect(dialog.querySelector('details')).toHaveAttribute('open')
  expect(dialog).toHaveTextContent('Jamie Example')
  expect(screen.getByLabelText(/contract rate/i)).toHaveValue(20)
  expect(screen.getByLabelText('Pay frequency')).toHaveValue('biweekly')
  expect(screen.getByLabelText('Days from period end to payday')).toHaveValue(4)
  expect(screen.getByText('Attendance required for hourly pay')).toBeVisible()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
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
    frequency: 'biweekly', rate_unit: 'hourly', pay_lag: 4, attendance_required: true,
    multiplier: 1.5, daily: 480, withholding: 8, contribution: 6,
  }))
})

it('defaults to a monthly salary paid in halves and distinguishes weekly salary from pay frequency', () => {
  const { container } = render(<LocalizationProvider preferredLocale="en"><form><ContractFields currency="USD" /></form></LocalizationProvider>)
  const form = container.querySelector('form')!
  const read = () => readContractFields(new FormData(form))
  const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  set(/Contract type/, 'Permanent')
  set('First effective date', '2027-03-01')
  set(/Contract rate/, '2000')
  set('Publication reason', 'New hire')
  expect(form.checkValidity()).toBe(true)
  expect(form.querySelector('[name="multiplier"]')).toBeNull()
  expect(form.querySelector('[name="weekly"]')).toBeNull()
  expect(read()).toMatchObject({ basis: 'fixed', rate_unit: 'monthly', rate: 2000, attendance_required: false,
    frequency: 'semimonthly', pay_lag: 0, multiplier: 1.5, withholding: 0, contribution: 0, daily: null, weekly: null })
  expect(screen.getByText(/half the monthly salary/)).toHaveTextContent('1st to the 15th')
  fireEvent.click(screen.getByLabelText('Track attendance'))
  set('Pay frequency', 'biweekly')
  expect(screen.getByText(/prorated by calendar days/)).toHaveTextContent('starting with the week the contract begins')
  set('Rate unit', 'weekly')
  set(/Contract rate/, '500')
  set('Days from period end to payday', '32')
  expect(form.checkValidity()).toBe(false)
  expect(read).toThrow()
  set('Days from period end to payday', '31')
  expect(read()).toMatchObject({ basis: 'fixed', rate_unit: 'weekly', frequency: 'biweekly', attendance_required: true, pay_lag: 31 })
  set('Pay basis', 'hourly')
  expect(screen.queryByLabelText('Track attendance')).not.toBeInTheDocument()
  expect(form.querySelector('[name="multiplier"]')).toHaveValue(1.5)
  expect(screen.getByLabelText('Rate unit')).toHaveAttribute('readonly')
  set(/Contract rate/, '25')
  expect(read()).toMatchObject({ basis: 'hourly', rate_unit: 'hourly', attendance_required: true, frequency: 'biweekly' })
})

it('describes the pay period and attendance policy in Spanish', async () => {
  render(<LocalizationProvider preferredLocale="es"><ContractFields currency="MXN" /></LocalizationProvider>)
  expect(await screen.findByLabelText('Frecuencia de pago')).toHaveDisplayValue('Quincenal (dos veces al mes)')
  expect(screen.getByText(/del día 1 al 15/)).toHaveTextContent('mitad del salario mensual')
  expect(screen.getByLabelText('Registrar asistencia')).not.toBeChecked()
})