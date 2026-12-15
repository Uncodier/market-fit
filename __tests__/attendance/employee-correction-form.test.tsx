import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { SWRConfig } from 'swr'
import { listAttendanceCorrections, requestAttendanceCorrection } from '@/app/attendance/clock-actions'
import { CorrectionRequest } from '@/app/clock/request-correction'
import type { AttendanceReceipt } from '@/app/attendance/clock-contract'

jest.mock('@/app/attendance/clock-actions',()=>({listAttendanceCorrections:jest.fn(), requestAttendanceCorrection:jest.fn()}))
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const receipt: AttendanceReceipt = { id:id(1),siteId:id(2),employeeId:id(3),locationId:id(4),scanLocationId:id(5),action:'out',recordedAt:'2025-06-15T21:00:00Z',timeZone:'America/New_York',version:1,status:'confirmed' }
beforeEach(()=>{
  jest.clearAllMocks();jest.mocked(listAttendanceCorrections).mockResolvedValue({data:[],error:null})
  jest.mocked(requestAttendanceCorrection).mockResolvedValue({data:null,error:'Not confirmed.'})
  Object.defineProperty(globalThis.crypto,'randomUUID',{configurable:true,value:()=>id(9)})
})
function mount(){return render(<LocalizationProvider preferredLocale="en"><SWRConfig value={{provider:()=>new Map()}}><CorrectionRequest actorId={id(6)} siteId={receipt.siteId} locationId={id(7)} receipts={[receipt]} /></SWRConfig></LocalizationProvider>)}
function fill(when:string){fireEvent.change(screen.getByLabelText(/Proposed time/),{target:{value:when}});fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Time confirmed with supervisor'}})}

it('corrects the original exit in its time zone, not another branch or a new event', async()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Correct this receipt'}))
  expect(screen.queryByLabelText('Missing action')).not.toBeInTheDocument();expect(screen.getByLabelText(/Proposed time/)).toHaveValue('2025-06-15T17:00')
  fill('2025-06-15T18:00');fireEvent.click(screen.getByRole('button',{name:'Submit for review'}));await screen.findByRole('alert')
  const expected={siteId:receipt.siteId,locationId:receipt.locationId,punchId:receipt.id,action:'out',proposedAt:'2025-06-15T22:00:00.000Z',reason:'Time confirmed with supervisor',requestId:id(9)}
  expect(requestAttendanceCorrection).toHaveBeenCalledWith(expected)
  fireEvent.click(screen.getByRole('button',{name:'Submit for review'}));await waitFor(()=>expect(requestAttendanceCorrection).toHaveBeenNthCalledWith(2,expected))
})
it('submits a distinct missing punch only after selecting the missing-punch action',async()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Add a missing punch'}));fill('2025-06-16T08:00')
  fireEvent.click(screen.getByRole('button',{name:'Submit for review'}));await screen.findByRole('alert')
  expect(requestAttendanceCorrection).toHaveBeenCalledWith(expect.objectContaining({punchId:null,locationId:id(7),action:'in'}))
})
it('does not guess a timestamp inside a branch DST gap',async()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Correct this receipt'}));fill('2025-03-09T02:30');fireEvent.click(screen.getByRole('button',{name:'Submit for review'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('unambiguous local time');expect(requestAttendanceCorrection).not.toHaveBeenCalled()
})
it('translates a correction in place without losing the draft or submitting a new request', async () => {
  const cache = new Map()
  const form = (locale: string) => <LocalizationProvider preferredLocale={locale}><SWRConfig value={{provider:()=>cache}}>
    <CorrectionRequest actorId={id(6)} siteId={receipt.siteId} locationId={id(7)} receipts={[receipt]} />
  </SWRConfig></LocalizationProvider>
  const view = render(form('en'))
  fireEvent.click(screen.getByRole('button',{name:'Correct this receipt'}))
  fill('2025-06-15T18:00')
  view.rerender(form('es'))
  expect(screen.getByLabelText('Motivo')).toHaveValue('Time confirmed with supervisor')
  expect(screen.getByLabelText('Hora propuesta (America/New_York)')).toHaveValue('2025-06-15T18:00')
  expect(screen.getByRole('button',{name:'Enviar para revisión'})).toBeEnabled()
  expect(requestAttendanceCorrection).not.toHaveBeenCalled()
  await waitFor(()=>expect(listAttendanceCorrections).toHaveBeenCalledTimes(1))
})

it('locks the correction dialog during submit and restores focus to its opener on dismissal',async()=>{
  let finish!: (value: Awaited<ReturnType<typeof requestAttendanceCorrection>>) => void
  jest.mocked(requestAttendanceCorrection).mockReturnValueOnce(new Promise(resolve=>{finish=resolve}))
  mount();const opener=screen.getByRole('button',{name:'Correct this receipt'});fireEvent.click(opener)
  const dialog=screen.getByRole('dialog');expect(dialog).toHaveAccessibleDescription()
  fill('2025-06-15T18:00'); const form=dialog.querySelector('form')!
  fireEvent.submit(form);fireEvent.submit(form);fireEvent.keyDown(dialog,{key:'Escape'})
  expect(requestAttendanceCorrection).toHaveBeenCalledTimes(1);expect(screen.getByRole('button',{name:'Cancel'})).toBeDisabled()
  finish({data:null,error:'Not confirmed.'});await screen.findByRole('alert');fireEvent.keyDown(dialog,{key:'Escape'})
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());await waitFor(()=>expect(opener).toHaveFocus())
})
