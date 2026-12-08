import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { SlipList } from '@/app/clock/payslips/slip-list'

it('labels each personal receipt with its frozen range, not an assumed seven-day week', () => {
  const id = '00000000-0000-4000-8000-000000000007'
  render(<LocalizationProvider preferredLocale="es"><SlipList page={1} rows={[
    { id, employer: 'Ejemplo', period: '2026-04-01', periodEnd: '2026-04-30' },
  ]} /></LocalizationProvider>)
  const receipt = screen.getByRole('link', { name: /Ejemplo.*2026-04-01.*2026-04-30/ })
  expect(receipt).toHaveTextContent('Período de pago: 2026-04-01 – 2026-04-30')
  expect(receipt).toHaveAttribute('href', `/clock/payslips/${id}`)
})