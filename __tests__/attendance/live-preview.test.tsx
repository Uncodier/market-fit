import '@testing-library/jest-dom'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { act, fireEvent, render, within, screen } from '@testing-library/react'
import { LiveDisplay } from '@/app/attendance/live/display'
import { LiveScan } from '@/app/clock/live/scan'
import { issueLivePreview, revokeLivePreview, scanLivePreview } from '@/app/attendance/live/actions'

jest.mock('@/app/attendance/live/actions', () => ({ issueLivePreview:jest.fn(), revokeLivePreview:jest.fn(), scanLivePreview:jest.fn() }))
jest.mock('react-qr-code', () => function QR({ value }: { value: string }) { return <output>{value}</output> })
const branch = { siteId:'site', locationId:'branch' }
beforeEach(() => { jest.clearAllMocks() })
afterEach(() => { jest.useRealTimers() })

it('issues only on demand, rotates using the display handle, and hides the QR after a failed refresh', async () => {
  jest.useFakeTimers()
  jest.mocked(issueLivePreview).mockResolvedValueOnce({ token:'first', displayId:'display', expiresAt:'2026-12-01T00:00:00Z' }).mockResolvedValueOnce(null)
  render(<LocalizationProvider preferredLocale="en"><LiveDisplay {...branch} /></LocalizationProvider>)
  expect(issueLivePreview).not.toHaveBeenCalled()
  const start = screen.getByRole('button',{name:'Start preview'})
  const footer = start.closest('.border-t')
  expect(footer).toHaveClass('justify-end', 'bg-muted/30')
  expect(footer).toContainElement(screen.getByRole('button',{name:'Revoke branch display'}))
  await act(async () => { fireEvent.click(start) })
  expect(screen.getByText(/clock\/live#preview=first/)).toBeInTheDocument()
  await act(async () => { jest.advanceTimersByTime(28000) })
  expect(jest.mocked(issueLivePreview).mock.calls).toEqual([[{...branch,displayId:null}],[{...branch,displayId:'display'}]])
  expect(screen.queryByText(/#preview=/)).not.toBeInTheDocument()
  expect(screen.getByText(/Display preview stopped/)).toBeInTheDocument()
  jest.mocked(revokeLivePreview).mockResolvedValue(true)
  await act(async () => { fireEvent.click(screen.getByRole('button',{name:'Revoke branch display'})) })
  await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Revoke branch display'})) })
  expect(revokeLivePreview).toHaveBeenCalledWith(branch)
})

it('checks only a preview fragment and never claims a clock-in on a valid or expired scan', async () => {
  window.history.replaceState(null, '', '/clock/live#preview=opaque&biometricVerified=true&sign=printed')
  jest.mocked(scanLivePreview).mockResolvedValueOnce({branchName:'North',status:'not_recorded'}).mockResolvedValueOnce(null)
  render(<LocalizationProvider preferredLocale="en"><LiveScan /></LocalizationProvider>)
  expect(scanLivePreview).not.toHaveBeenCalled()
  const button=screen.getByRole('button',{name:'Check branch code'})
  fireEvent.click(button)
  expect(await screen.findByText('Code checked for North. No time was recorded.')).toBeInTheDocument()
  expect(scanLivePreview).toHaveBeenCalledWith({token:'opaque'})
  fireEvent.click(button)
  expect(await screen.findByText(/Code unavailable/)).toBeInTheDocument()
  expect(screen.getAllByRole('button')).toEqual([button])
})
it('switches the preview warning and controls to Spanish without issuing another code', async () => {
  jest.useFakeTimers()
  jest.mocked(issueLivePreview).mockResolvedValue({ token:'preview', displayId:'display', expiresAt:'2026-12-01T00:00:00Z' })
  const view = render(<LocalizationProvider preferredLocale="en"><LiveDisplay {...branch} /></LocalizationProvider>)
  await act(async () => { fireEvent.click(screen.getByRole('button', {name:'Start preview'})) })
  view.rerender(<LocalizationProvider preferredLocale="es"><LiveDisplay {...branch} /></LocalizationProvider>)
  expect(screen.getByText('Solo vista previa · no registra asistencia')).toBeVisible()
  expect(screen.getByRole('button', {name:'Revocar pantalla de la sucursal'})).toBeEnabled()
  expect(issueLivePreview).toHaveBeenCalledTimes(1)
})
