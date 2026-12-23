import { randomUUID } from 'node:crypto'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { AttendanceCapacity } from '@/app/billing/attendance-capacity'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { changeEmployee } from '@/app/hr/people-actions'

const mockRpc = jest.fn()
const mockFrom = jest.fn()
const mockSelect = jest.fn()
const mockEq = jest.fn()
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: mockRpc, from: mockFrom }) }))
jest.mock('@/app/hr/people-actions', () => ({ changeEmployee: jest.fn() }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => null }))
jest.mock('@/app/components/ui/use-btn-glass-motion', () => ({ useBtnGlassMotion: () => () => undefined }))
jest.mock('@/app/components/navigation/NavigationLink', () => ({
  NavigationLink: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}))

const originalCrypto = Object.getOwnPropertyDescriptor(global, 'crypto')
const initial = { active: 53, included: 50, additional: 3, authorizedAdditional: 5 }
const progress = 'Empleados con acceso solo a asistencia'
const add = 'Añadir una plaza de empleado'
const remove = 'Quitar una plaza de empleado'
const confirm = 'Confirmar cambio'

function pending(count: number | null) {
  const query = { count, eq: mockEq, select: mockSelect, error: count == null }
  mockFrom.mockReturnValue(query)
  mockSelect.mockReturnValue(query)
  mockEq.mockReturnValue(query)
}

beforeAll(() => {
  Object.defineProperty(global, 'crypto', { value: { randomUUID }, configurable: true })
})
afterAll(() => {
  if (originalCrypto) Object.defineProperty(global, 'crypto', originalCrypto)
  else Reflect.deleteProperty(global, 'crypto')
})
beforeEach(() => {
  jest.clearAllMocks()
  pending(0)
  mockRpc.mockResolvedValue({ data: initial, error: null })
  localStorage.setItem('makinari-locale', 'es')
})
afterEach(() => {
  localStorage.clear()
  document.cookie = 'makinari-locale=; path=/; max-age=0'
})

function renderCapacity() {
  render(<LocalizationProvider>
    <SWRConfig value={{ provider: () => new Map() }}>
      <AttendanceCapacity actorId="owner" siteId="site-a" />
    </SWRConfig>
  </LocalizationProvider>)
}

it('shows actual progress, not a slider, and keeps the quantity separate from actual usage', async () => {
  mockRpc.mockResolvedValueOnce({ data: { included: 50, active: 25, additional: 0, authorizedAdditional: 0 } })
  renderCapacity()
  const bar = await screen.findByRole('progressbar', { name: progress })
  expect(bar).toHaveAttribute('aria-valuenow', '50')
  expect(bar.firstElementChild).toHaveStyle({ width: '50%' })
  expect(screen.queryByRole('slider')).toBeNull()
  expect(screen.queryByRole('spinbutton')).toBeNull()
  expect(screen.getByRole('button', { name: remove })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: add }))
  expect(screen.getByText(/Cupo total: 51/)).toHaveTextContent('1 USD/mes')
  expect(bar).toHaveAttribute('aria-valuenow', '50')
  const footer = within(screen.getByTestId('employee-addons-footer'))
  expect(footer.getByRole('button', { name: confirm })).toHaveAccessibleDescription(/no compra licencias/)
  fireEvent.click(footer.getByRole('button', { name: 'Cancelar' }))
  expect(screen.queryByTestId('employee-addons-footer')).toBeNull()
  expect(changeEmployee).not.toHaveBeenCalled()
})

it('preselects only missing slots for capacity-blocked employees and saves the new total on confirmation', async () => {
  pending(4)
  renderCapacity()
  expect(await screen.findByRole('alert')).toHaveTextContent('En espera de cupo: 4 · Plazas adicionales necesarias: 2')
  expect(mockFrom).toHaveBeenCalledWith('attendance_employees')
  expect(mockSelect).toHaveBeenCalledWith('id', { count: 'exact', head: true })
  expect(mockEq.mock.calls).toEqual([['site_id', 'site-a'], ['enrollment_state', 'pending'], ['pending_reason', 'capacity']])
  expect(screen.getByText('7')).toBeVisible()
  expect(screen.getByText(/Cupo total: 57/)).toHaveTextContent('7 USD/mes')
  expect(screen.getByRole('button', { name: remove })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.getByText('5')).toBeVisible()
  expect(changeEmployee).not.toHaveBeenCalled()
  expect(mockRpc).toHaveBeenCalledTimes(1)

  fireEvent.click(screen.getByRole('button', { name: add }))
  mockRpc.mockResolvedValue({ data: { ...initial, authorizedAdditional: 7 }, error: null })
  fireEvent.click(screen.getByRole('button', { name: confirm }))
  expect(await screen.findByText('Cupo de empleados actualizado.')).toBeVisible()
  expect(changeEmployee).toHaveBeenCalledWith({ site: 'site-a', actor: 'owner' }, { kind: 'capacity', additional: 7 })
  expect(mockRpc).toHaveBeenLastCalledWith('attendance_capacity_summary', { p_site_id: 'site-a' })
  expect(screen.queryByRole('button', { name: confirm })).toBeNull()
  expect(screen.getByText(/ya pueden reintentar/)).toBeVisible()
})

it('never reduces below actual usage and leaves the saved count unchanged on failure', async () => {
  renderCapacity()
  const minus = await screen.findByRole('button', { name: remove })
  fireEvent.click(minus)
  fireEvent.click(minus)
  expect(minus).toBeDisabled()
  expect(screen.getByText('3')).toBeVisible()
  jest.mocked(changeEmployee).mockRejectedValueOnce(new Error('Not authorized'))
  fireEvent.click(screen.getByRole('button', { name: confirm }))
  expect(await screen.findByText(/No se pudo confirmar el nuevo límite/)).toBeVisible()
  expect(screen.getByText('Complementos de empleados actuales: 5')).toBeVisible()
})

it('does not assume zero pending employees when the count is unavailable', async () => {
  pending(null)
  renderCapacity()
  expect(await screen.findByRole('alert')).toHaveTextContent('Cupo no disponible')
  expect(screen.queryByRole('button', { name: add })).toBeNull()
})

it('keeps reconciliation independent from the draft and reuses its request id on retry', async () => {
  renderCapacity()
  fireEvent.click(await screen.findByText('Detalles de uso'))
  const record = await screen.findByRole('button', { name: /Registrar el uso actual/ })
  fireEvent.click(screen.getByRole('button', { name: add }))
  mockRpc.mockResolvedValueOnce({ error: true })
  fireEvent.click(record)
  await screen.findByText(/No se pudo confirmar el registro/)
  const request = mockRpc.mock.calls[1]?.[1]
  expect(request).toEqual({ p_site_id: 'site-a', p_request_id: expect.any(String) })
  mockRpc.mockResolvedValueOnce({ data: { ...initial, id: request.p_request_id, measuredAt: '2026-12-22T12:00:00Z' } })
  fireEvent.click(record)
  expect(await screen.findByText(/3 empleados adicionales el/)).toBeVisible()
  expect(mockRpc).toHaveBeenCalledTimes(3)
  expect(mockRpc).toHaveBeenLastCalledWith('attendance_measure_billing', request)
  expect(changeEmployee).not.toHaveBeenCalled()
})