import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { SWRConfig } from 'swr'
import { AdminCorrections } from '@/app/attendance/admin-corrections'
import { listCorrectionQueue, type QueueItem } from '@/app/attendance/correction-queue-actions'
import { reviewAttendanceCorrection } from '@/app/attendance/clock-actions'

jest.mock('@/app/attendance/correction-queue-actions', () => ({ listCorrectionQueue: jest.fn() }))
jest.mock('@/app/attendance/clock-actions', () => ({ reviewAttendanceCorrection: jest.fn() }))
const scope = { siteId: 'site', actorId: 'admin', locationId: 'north' }
const item: QueueItem = { id: 'correction', siteId:'site', employeeId:'employee-id', employeeNumber:'12', displayName:'Sam Lee',
  branchName:'North office',locationId:'north',timeZone:'America/New_York',status:'pending',punchId:'punch',action:'out',originalAt:'2026-06-01T12:00:00Z',
  proposedAt:'2026-06-01T13:00:00Z', requestedAt:'2026-06-02T13:00:00Z', reason:'Incorrect punch',reviewReason:null,reviewedAt:null,canReview:true }
const list = jest.mocked(listCorrectionQueue)
function draw(locale = 'en') {
  const cache = new Map()
  return render(<AdminCorrections {...scope} />, { wrapper: ({children}) => <LocalizationProvider preferredLocale={locale}><SWRConfig value={{provider:()=>cache,dedupingInterval:0}}>{children}</SWRConfig></LocalizationProvider> })
}
beforeEach(() => jest.clearAllMocks())

test('identifies a request and requires an explicit decision; accepting frozen time reports an adjustment, not approval', async () => {
  list.mockResolvedValue({data:{ rows:[item],next:null },error:null})
  jest.mocked(reviewAttendanceCorrection).mockResolvedValue({data:{...item,status:'pending_adjustment',decisionOutcome:'pending_adjustment'},error:null})
  draw()
  expect(await screen.findByRole('table', {name: 'Correction requests'})).toBeVisible()
  expect(await screen.findByText('Sam Lee')).toBeVisible()
  expect(screen.getByText('Employee #12')).toBeVisible()
  expect(screen.getByText(/North office · Clock out/)).toBeVisible()
  expect(screen.getByText('Original time').nextElementSibling).toHaveTextContent('08:00:00 -04:00 (America/New_York)')
  expect(screen.getByText('Proposed time').nextElementSibling).toHaveTextContent('09:00:00 -04:00 (America/New_York)')
  fireEvent.click(screen.getByRole('button',{name:'Review'}))
  expect(screen.getByRole('dialog',{name:'Review · Sam Lee'})).toBeVisible()
  expect(screen.getByLabelText('Review decision')).toHaveValue('')
  fireEvent.change(screen.getByLabelText('Review decision'), {target:{value:'approved'}})
  fireEvent.change(screen.getByLabelText('Decision reason'), {target:{value:'Checked with employee'}})
  list.mockResolvedValue({data:{rows:[],next:null},error:null})
  fireEvent.click(screen.getByRole('button',{name:'Save decision'}))
  expect(await screen.findByText('Sam Lee: queued for payroll adjustment. No time was changed or paid.')).toHaveAttribute('role','status')
  expect(reviewAttendanceCorrection).toHaveBeenCalledWith({siteId:'site',correctionId:'correction',decision:'approved',reason:'Checked with employee'})
  expect(await screen.findByText('No correction requests for this selection.')).toBeVisible()
})

test('forwards branch, status and stable cursor, resets navigation on scope change, and never offers self review', async () => {
  const next = {id:item.id,requestedAt:item.requestedAt}
  list.mockResolvedValue({data:{rows:[{...item,canReview:false,originalAt:null,punchId:null,employeeNumber:null}],next},error:null})
  const view = draw()
  expect(await screen.findByText(/Missing punch — no original time/)).toBeVisible()
  expect(screen.getByText(/Employee ID employee-id/)).toBeVisible()
  expect(screen.queryByText('Save decision')).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('Next'))
  await waitFor(()=>expect(list).toHaveBeenLastCalledWith({siteId:'site',locationId:'north',status:'pending',cursor:next}))
  fireEvent.change(screen.getByLabelText('Request status'),{target:{value:'pending_adjustment'}})
  await waitFor(()=>expect(list).toHaveBeenLastCalledWith({siteId:'site',locationId:'north',status:'pending_adjustment',cursor:null}))
  expect(screen.getByText('Previous')).toBeDisabled()
  view.rerender(<AdminCorrections {...scope} locationId="south" />)
  await waitFor(()=>expect(list).toHaveBeenLastCalledWith({siteId:'site',locationId:'south',status:'pending_adjustment',cursor:null}))
})

test('Spanish review preserves evidence and distinguishes closed payroll adjustments from approved corrections', async () => {
  list.mockResolvedValue({ data: { rows: [{ ...item, status: 'pending_adjustment', canReview: false }], next: null }, error: null })
  draw('es')
  expect(await screen.findByText('Empleado n.º 12')).toBeVisible()
  expect(screen.getByText('North office · Salida')).toBeVisible()
  expect(screen.getByText('Hora original').nextElementSibling).toHaveTextContent('08:00:00 -04:00 (America/New_York)')
  expect(screen.getByText(item.reason)).toBeVisible()
  expect(screen.getByText(/Las horas de la nómina cerrada no se modificaron/)).toBeVisible()
  expect(screen.queryByRole('button', {name: 'Guardar decisión'})).not.toBeInTheDocument()
})
