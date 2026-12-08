import { fireEvent, render, screen, within } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { RunDetail, type Run } from '@/app/payroll/run-detail'

jest.mock('@/app/context/SiteContext', () => ({ useSite: jest.fn() }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useScreenAccess: jest.fn() }))
jest.mock('@/app/components/navigation/NavigationLink', () => ({ NavigationLink: () => null }))

const line = {
  ordinaryMinutes: 180, extraMinutes: 30, gross: 100, withholding: 12.5, contribution: 6.75,
  contract: { id: 'contract-01', basis: 'hourly' as const, contract_type: 'Operator agreement', rate: 26.667, multiplier: 1.5,
    withholding_pct: 12.5, contribution_pct: 6.75, starts: '2026-11-02', ends: '2026-11-08' },
  segments: [{ flagged: 7, overDailyCap: 3, overWeeklyCap: 7, evidence: { day: '2026-11-03', approval_id: 'approval-01', interval_id: 'interval-01', branch: 'branch-01' } }],
}
const result: Run = {
  run: 'run-01', state: 'draft', revision: 'review-v1', remittances: [],
  snapshot: {
    currency: 'MXN', employer: 'Test employer', periodStart: '2026-11-02', periodEnd: '2026-11-08', payDate: '2026-11-10', blocked: false,
    gross: 100, net: 87.5, withholding: 12.5, contribution: 6.75,
    employees: [{ employee: 'emp-01', name: 'Test employee', gross: 100, net: 87.5, withholding: 12.5, contribution: 6.75, issues: [], lines: [line] }],
  },
}
const draw = (run = result) => render(<LocalizationProvider preferredLocale="es"><RunDetail result={run}/></LocalizationProvider>)

it('shows snapshot earnings less withholding, without counting withholding as an employer expense', () => {
  const { container } = draw()
  expect(screen.getByRole('heading', { name: 'Estado de nómina' })).toBeVisible()
  const cards = Array.from(container.querySelectorAll('[data-report-kpi]'))
  expect(cards).toHaveLength(3)
  expect(cards[1]).toHaveTextContent(/Salario neto.*87,50\s*MXN/)
  expect(cards[2]).toHaveTextContent(/Costo total del empleador.*106,75\s*MXN/)
  expect(screen.getByText(/-12,50\s*MXN/)).toBeVisible()
  const employee = within(screen.getByRole('table', { name: 'Nómina por empleado' }))
  for (const amount of ['100,00', '12,50', '87,50', '6,75']) {
    expect(employee.getByText(new RegExp(`${amount}\\s*MXN`))).toBeVisible()
  }
  expect(employee.getByRole('button', { name: 'Test employee' })).toBeVisible()
})

it('discloses the approved source identifiers, flags and precise rate only for the selected employee', () => {
  draw()
  expect(screen.getByRole('status')).toHaveTextContent('7 minutos señalados')
  expect(screen.queryByText('interval-01')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Test employee' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Test employee' }))
  expect(dialog.getByText(/26,667 MXN.*180 minutos ordinarios.*30 minutos extra.*1,5/)).toBeVisible()
  fireEvent.click(dialog.getByText('Detalle del tiempo aprobado (1)'))
  for (const id of ['approval-01', 'interval-01', 'branch-01', '2026-11-03']) expect(dialog.getByText(id)).toBeVisible()
  expect(dialog.getByText('7 minutos señalados (3 diarios, 7 semanales); todos remunerados')).toBeVisible()
})

it('represents an empty reviewed week with real zero totals and no evidence trigger', () => {
  draw({ ...result, snapshot: { ...result.snapshot, employees: [], gross: 0, withholding: 0, net: 0, contribution: 0 } })
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getAllByText(/0,00\s*MXN/).length).toBeGreaterThan(0)
  expect(screen.queryByText(/-0,00/)).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
})