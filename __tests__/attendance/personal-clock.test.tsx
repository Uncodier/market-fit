import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { SWRConfig } from 'swr'
import { PersonalClock } from '@/app/clock/personal-clock'
import { getAttendanceReceipts, punchAttendance, scanAttendanceSign } from '@/app/attendance/clock-actions'
import { myEnrollment } from '@/app/clock/enrollment-actions'

jest.mock('@/app/attendance/clock-actions',()=>({scanAttendanceSign:jest.fn(),punchAttendance:jest.fn(),getAttendanceReceipts:jest.fn()}))
jest.mock('@/app/clock/enrollment-actions',()=>({myEnrollment:jest.fn()}))
jest.mock('@/app/clock/my-sites',()=>({MyAttendanceSites:()=>null}))
jest.mock('@/app/clock/request-correction',()=>({CorrectionRequest:()=> <button>Request correction</button>}))
jest.mock('@/app/clock/clock-login',()=>({ClockLogin:()=> <button>Sign in</button>}))

const token='aaaaaaaf-0001-4000-8000-000000000001',actor='aaaaaaaf-0001-4000-8000-000000000002'
const branch={siteId:actor,locationId:token,branchName:'North',timeZone:'UTC',radiusMeters:100,maxAccuracyMeters:20,version:1,eligible:true,nextAction:'in' as const}
const getCurrentPosition=jest.fn()
function mount(actorId:string|null=actor){return render(<LocalizationProvider preferredLocale="en"><SWRConfig value={{provider:()=>new Map(),dedupingInterval:0,shouldRetryOnError:false}}><PersonalClock actorId={actorId}/></SWRConfig></LocalizationProvider>)}
beforeEach(()=>{
  jest.clearAllMocks();window.history.replaceState(null,'',`/clock#sign=${token}`)
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition}})
  Object.defineProperty(globalThis.crypto,'randomUUID',{configurable:true,value:()=>actor})
  jest.mocked(scanAttendanceSign).mockResolvedValue({data:branch,error:null})
  jest.mocked(myEnrollment).mockResolvedValue({data:null,error:null})
  jest.mocked(getAttendanceReceipts).mockResolvedValue({data:[],error:null})
})
it('does not resolve a sign or collect location before personal login',()=>{
  mount(null);expect(screen.getByText('Sign in')).toBeInTheDocument();expect(scanAttendanceSign).not.toHaveBeenCalled();expect(getCurrentPosition).not.toHaveBeenCalled()
})
it('does not record a punch on a scan or on denied location; keeps correction available',async()=>{
  getCurrentPosition.mockImplementation((_ok,fail)=>fail(new Error('Denied')))
  mount();const button=await screen.findByRole('button',{name:'Share location and clock in'})
  expect(getCurrentPosition).not.toHaveBeenCalled();fireEvent.click(button)
  expect(await screen.findByText(/Not recorded: current location/)).toBeInTheDocument()
  expect(punchAttendance).not.toHaveBeenCalled();expect(screen.getByText('Request correction')).toBeInTheDocument()
})
it('confirms explicit action, sends a fresh fix and retries an uncertain request under the same ID',async()=>{
  getCurrentPosition.mockImplementation(ok=>ok({coords:{latitude:1,longitude:2,accuracy:6},timestamp:Date.now()}))
  jest.mocked(punchAttendance).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({error:null,data:{id:'receipt-id',employeeId:actor,siteId:actor,locationId:token,timeZone:'UTC',status:'confirmed',action:'in',recordedAt:'2026-01-01T10:15:00Z',version:1}})
  mount();const button=await screen.findByRole('button',{name:'Share location and clock in'});fireEvent.click(button)
  await screen.findByText(/Could not confirm the result/);fireEvent.click(button)
  await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent(/Confirmed: clock in.*receipt-id/))
  expect(punchAttendance).toHaveBeenCalledTimes(2)
  for(const [args] of jest.mocked(punchAttendance).mock.calls)expect(args).toEqual(expect.objectContaining({token,action:'in',version:1,requestId:actor,accuracyMeters:6}))
})
it('shows a single personal heading and requires an explicit punch in Spanish', async () => {
  render(<LocalizationProvider preferredLocale="es"><SWRConfig value={{provider:()=>new Map()}}><PersonalClock actorId={actor}/></SWRConfig></LocalizationProvider>)
  expect(await screen.findByRole('button',{name:'Compartir ubicación y registrar entrada'})).toBeEnabled()
  expect(screen.getAllByRole('heading',{level:1})).toHaveLength(1)
  expect(screen.getByRole('heading',{name:'Mi asistencia'})).toBeVisible()
  expect(screen.getByText(/guarda el resultado, no tus coordenadas/)).toBeVisible()
  expect(getCurrentPosition).not.toHaveBeenCalled()
  expect(punchAttendance).not.toHaveBeenCalled()
})
