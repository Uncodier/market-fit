import { render, screen, within } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import ClockLoading from '@/app/clock/loading'
import LiveLoading from '@/app/clock/live/loading'
import SlipsLoading from '@/app/clock/payslips/loading'

it.each([ClockLoading,LiveLoading,SlipsLoading])('renders an inert, localized personal-route fallback', Loading=>{
  const {container} = render(<LocalizationProvider preferredLocale="es"><Loading/></LocalizationProvider>)
  const status=screen.getByRole('status');expect(status).toHaveAttribute('aria-busy','true');expect(status).toHaveAccessibleName(/Cargando/)
  expect(within(status).queryByRole('button')).toBeNull();expect(container.querySelector('input,a,select,textarea')).toBeNull()
  expect(status.querySelector('[aria-hidden="true"] .animate-pulse')).not.toBeNull()
})
