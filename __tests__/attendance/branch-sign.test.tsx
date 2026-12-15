import '@testing-library/jest-dom'
import { TextEncoder } from 'node:util'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { BranchSign } from '@/app/attendance/branch-sign'
import { configureAttendanceSign, getAttendanceSign, revokeAttendanceSign } from '@/app/attendance/clock-actions'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import en from '@/app/context/locales/screens/attendance-settings-en.json'
import es from '@/app/context/locales/screens/attendance-settings-es.json'
import { downloadSettingsQr } from '@/app/components/settings/share-qr'

jest.mock('@/app/attendance/clock-actions', () => ({ configureAttendanceSign: jest.fn(), getAttendanceSign: jest.fn(), revokeAttendanceSign: jest.fn() }))
jest.mock('@/app/components/settings/share-qr', () => ({ downloadSettingsQr: jest.fn() }))
const scope = { siteId:'site', locationId:'north' }

beforeAll(() => { Object.assign(globalThis, { TextEncoder }) })
afterEach(() => {jest.restoreAllMocks(); jest.clearAllMocks()})
test('both settings catalogs cover the same fields and interpolation values', () => {
  expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort())
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    expect(es[key].match(/{{\w+}}/g)).toEqual(en[key].match(/{{\w+}}/g))
  }
})

test('Spanish sign actions use the branch scope, localized errors, and an explicit revocation confirmation', async () => {
  jest.mocked(getAttendanceSign).mockResolvedValue({data:null,error:'Sign in to continue.'})
  jest.mocked(configureAttendanceSign).mockResolvedValue({data:{token:'sign',locationId:'north',version:1},error:null})
  jest.mocked(revokeAttendanceSign).mockResolvedValue({data:true,error:null})
  const view = (locale:string) => <LocalizationProvider preferredLocale={locale}><BranchSign {...scope} name="North" /></LocalizationProvider>
  const {rerender} = render(view('es'))
  expect(getAttendanceSign).not.toHaveBeenCalled()
  expect(configureAttendanceSign).not.toHaveBeenCalled()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Ver cartel vigente'}))
  expect(await screen.findByText('Inicia sesión para continuar.')).toBeVisible()
  expect(getAttendanceSign).toHaveBeenCalledWith(scope)
  fireEvent.click(screen.getByText('Gestionar cartel impreso'))
  fireEvent.change(screen.getByLabelText('Latitud'),{target:{value:'10'}})
  fireEvent.change(screen.getByLabelText('Longitud'),{target:{value:'-70'}})
  fireEvent.change(screen.getByLabelText('Zona horaria de la sucursal'),{target:{value:'UTC'}})
  const issue = screen.getByRole('button',{name:'Emitir cartel para imprimir'})
  expect(issue.closest('.border-t')).toHaveClass('justify-end', 'bg-muted/30')
  fireEvent.click(issue)
  expect(await screen.findByRole('link',{name:'Abrir mi registro de asistencia'})).toHaveAttribute('href',`${window.location.origin}/clock#sign=sign`)
  expect(configureAttendanceSign).toHaveBeenCalledWith({...scope,latitude:10,longitude:-70,timeZone:'UTC',radiusMeters:100,maxAccuracyMeters:30})
  const revoke = screen.getByRole('button',{name:'Revocar cartel'})
  fireEvent.click(revoke)
  expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription('¿Revocar el cartel impreso de North?')
  fireEvent.click(screen.getByRole('button',{name:'Cancelar'}))
  expect(revokeAttendanceSign).not.toHaveBeenCalled()
  expect(screen.getByRole('link',{name:'Abrir mi registro de asistencia'})).toBeVisible()
  fireEvent.click(revoke)
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Revocar cartel'}))
  expect(await screen.findByText('Cartel revocado.')).toBeVisible(); expect(revokeAttendanceSign).toHaveBeenCalledWith(scope)
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  rerender(view('en')); expect(screen.getByText('Sign revoked.')).toBeVisible()
})

const current = { enabled: true as const, token: 'a&b/#c', locationId: scope.locationId, version: 1,
  latitude: 10, longitude: -70, radiusMeters: 100, maxAccuracyMeters: 30, timeZone: 'UTC' }
function view(siteId = scope.siteId, locationId = scope.locationId) {
  return <LocalizationProvider preferredLocale="en"><BranchSign siteId={siteId} locationId={locationId} name={locationId} /></LocalizationProvider>
}

test('Show shares the original sign without issuing one, and scope changes remove every sharing action', async () => {
  const writeText = jest.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  jest.mocked(getAttendanceSign).mockResolvedValue({ data: current, error: null })
  const { rerender } = render(view())
  fireEvent.click(screen.getByRole('button', { name: 'Show current sign' }))
  const link = await screen.findByRole('link', { name: 'Open personal clock' })
  const url = `${window.location.origin}/clock#sign=a%26b%2F%23c`
  expect(link).toHaveAttribute('href', url)
  expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(screen.getByText(url)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Copy clock link' }))
  expect(writeText).toHaveBeenCalledWith(url)
  fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }))
  const qr = screen.getByTitle('Printed QR · north').closest('svg')!
  expect(downloadSettingsQr).toHaveBeenCalledWith(qr.parentElement!.id, 'north-attendance-qr.png', 'print')
  expect(configureAttendanceSign).not.toHaveBeenCalled()
  rerender(view('other-site'))
  expect(qr).not.toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.queryByText(url)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /download|copy/i })).not.toBeInTheDocument()
})

test('a pending sign lookup cannot reveal its result after switching branches', async () => {
  let resolve!: (value: { data: typeof current; error: null }) => void
  jest.mocked(getAttendanceSign).mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const { rerender } = render(view())
  fireEvent.click(screen.getByRole('button', { name: 'Show current sign' }))
  rerender(view(scope.siteId, 'south'))
  await act(async () => resolve({ data: current, error: null }))
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Show current sign' })).toBeEnabled()
})

test('an uncertain rotation leaves no old sign to distribute, and Show does not issue an inactive sign', async () => {
  jest.mocked(getAttendanceSign).mockResolvedValueOnce({ data: current, error: null })
    .mockResolvedValueOnce({ data: { enabled: false }, error: null })
  jest.mocked(configureAttendanceSign).mockRejectedValueOnce(new Error('Connection lost'))
  render(view())
  fireEvent.click(screen.getByRole('button', { name: 'Show current sign' }))
  await screen.findByRole('link')
  fireEvent.click(screen.getByText('Manage printed sign'))
  fireEvent.submit(screen.getByRole('button', { name: 'Issue printed sign' }).closest('form')!)
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(await screen.findByText(/Could not confirm issue/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Show current sign' }))
  expect(await screen.findByText(/There is no active printed sign/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Download PNG' })).not.toBeInTheDocument()
  expect(configureAttendanceSign).toHaveBeenCalledTimes(1)
})
