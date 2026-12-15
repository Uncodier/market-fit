import '@testing-library/jest-dom'
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import TimesheetsPage from '@/app/attendance/timesheets/page'
import { approveTimesheet, exportTimesheets, reviewTimesheet, listPendingAdjustments } from '@/app/attendance/timesheets/actions'
import { approvedCsv } from '@/app/attendance/timesheets/csv'
import type { Approved } from '@/app/attendance/timesheets/contract'

const scope='aaaaaaaf-0001-4000-8000-000000000001', revision='a'.repeat(64)
jest.mock('@/app/context/SiteContext',()=>({useSite:()=>({currentSite:{id:scope},requestScope:{siteId:scope,actorId:scope}})}))
jest.mock('@/app/context/ScreenAccessContext',()=>({useScreenAccess:()=>({isReady:true,isSiteAdmin:true,canAccessNavKey:()=>true})}))
jest.mock('@/app/components/navigation/NavigationLink',()=>({NavigationLink:({children,href}:React.ComponentProps<'a'>)=><a href={href}>{children}</a>}))
jest.mock('@/app/components/ui/sticky-header',()=>({StickyHeader:({children}:{children:React.ReactNode})=><header>{children}</header>}))
const mockRpc = jest.fn()
jest.mock('@/lib/supabase/client',()=>({createClient:()=>({rpc:mockRpc,from:()=>{const q={select:()=>q,eq:()=>q,order:()=>q,range:async()=>({data:[{id:scope,label:'Test option'}]})};return q}})}))
jest.mock('@/app/attendance/timesheets/actions',()=>({reviewTimesheet:jest.fn(),approveTimesheet:jest.fn(),exportTimesheets:jest.fn(),listPendingAdjustments:jest.fn()}))
const row={start_source_id:scope,end_source_id:scope,start_correction_id:null,end_correction_id:scope,start_at:'2024-01-01T22:00:00Z',end_at:'2024-01-02T01:00:00Z',minutes:180,time_zone:'UTC'}
async function mount(locale="en"){render(<LocalizationProvider preferredLocale={locale}><SWRConfig value={{provider:()=>new Map(),dedupingInterval:0}}><TimesheetsPage/></SWRConfig></LocalizationProvider>);await screen.findAllByRole('option',{name:'Test option'})}
async function select(){await mount();for(const name of ['Employee','Branch']) fireEvent.change(screen.getByLabelText(name),{target:{value:scope}})
  await act(async()=>{fireEvent.change(screen.getByLabelText('Clock-in local date'),{target:{value:'2024-01-01'}})})}
function confirmAction(name: string) {
  fireEvent.click(screen.getByRole('button',{name}))
  fireEvent.click(within(screen.getByRole('alertdialog',{name})).getByRole('button',{name}))
}
beforeEach(()=>{jest.resetAllMocks();jest.mocked(listPendingAdjustments).mockResolvedValue([]);window.matchMedia=jest.fn().mockReturnValue({matches:true,addEventListener:jest.fn(),removeEventListener:jest.fn()})})
it('approves only the reviewed revision and displays immutable confirmation',async()=>{
  const sheet={revision,pending:false,ready:true,rows:[row]}
  jest.mocked(reviewTimesheet).mockResolvedValueOnce(sheet).mockResolvedValue({...sheet,approval:scope,ready:false});jest.mocked(approveTimesheet).mockResolvedValue({outcome:'approved',approvalId:scope})
  await select();expect(await screen.findByText(/Includes approved correction/)).toBeInTheDocument();confirmAction('Approve worked time')
  await screen.findByText(/Immutable approval/);expect(approveTimesheet).toHaveBeenCalledWith({siteId:scope,locationId:scope,employeeId:scope,day:'2024-01-01',revision})
  expect(screen.queryByRole('button',{name:'Approve worked time'})).not.toBeInTheDocument()
})
it('shows unresolved time without offering payment',async()=>{
  jest.mocked(reviewTimesheet).mockResolvedValue({revision,pending:true,ready:false,rows:[{...row,minutes:null,end_at:null,issue:'Open clock-in'}]})
  await select();expect(await screen.findByRole('alert')).toHaveTextContent(/pending corrections/);expect(screen.getByRole('button',{name:'Approve worked time'})).toBeDisabled()
})
it('exports only a valid bounded period and handles an empty result',async()=>{
  jest.mocked(exportTimesheets).mockResolvedValue([]);await mount();const button=screen.getByRole('button',{name:'Download CSV'})
  const set=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}})
  set('First date','2024-01-01');set('Last date','2024-02-01');expect(button).toBeDisabled();set('Last date','2024-01-31');fireEvent.click(button)
  await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('No approved intervals'));expect(exportTimesheets).toHaveBeenCalledWith({siteId:scope,from:'2024-01-01',through:'2024-01-31'})
})
it('CSV quotes cells, neutralizes formula prefixes and excludes unlisted fields',()=>{
  const csv=approvedCsv([{...row,time_zone:'  ="1,2"',secret:'private'} as unknown as Approved]);expect(csv).toContain(`"'  =""1,2"""`);expect(csv).not.toContain('private');expect(csv).toMatch(/\r\n$/)
})

it('downloads the returned approved intervals without changing CSV columns for Spanish', async () => {
  const approved: Approved[] = [{ ...row, id:scope, approval_id:scope, employee_id:scope,
    location_id:scope, work_date:'2024-01-01', approved_at:row.end_at, approved_by:scope, classification:'worked' }]
  jest.mocked(exportTimesheets).mockResolvedValue(approved)
  const createUrl = URL.createObjectURL, revokeUrl = URL.revokeObjectURL
  const create = jest.fn((_blob: Blob | MediaSource) => 'blob:approved-intervals')
  URL.createObjectURL = create
  URL.revokeObjectURL = jest.fn()
  let filename = ''
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download
  })
  try {
    await mount('es')
    for (const label of ['Fecha inicial','Fecha final']) fireEvent.change(screen.getByLabelText(label), {target:{value:'2024-01-01'}})
    fireEvent.click(screen.getByRole('button', {name:'Descargar CSV'}))
    expect(await screen.findByRole('status')).toHaveTextContent('Intervalos aprobados exportados: 1')
    expect(filename).toBe('approved-time-2024-01-01-2024-01-01.csv')
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.objectContaining({type:'text/csv;charset=utf-8'}))
    const reader = new FileReader()
    const content = new Promise(resolve => { reader.onload = () => resolve(reader.result) })
    const blob = create.mock.calls[0][0]
    if (!(blob instanceof Blob)) throw new Error('Expected a CSV blob')
    reader.readAsText(blob)
    expect(await content).toBe(approvedCsv(approved))
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:approved-intervals'), {timeout:2000})
  } finally {
    click.mockRestore()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
  }
})
it('identifies queued time as not approved or paid and shows its frozen run',async()=>{
  jest.mocked(reviewTimesheet).mockResolvedValue({revision,pending:false,ready:true,rows:[row]})
  jest.mocked(approveTimesheet).mockResolvedValue({outcome:'pending_adjustment',runIds:[scope]})
  jest.mocked(listPendingAdjustments).mockResolvedValue([{id:scope,recorded_at:'2024-01-08T10:00:00Z',employee_id:scope,display_name:'Jane',branch:'North',run_id:scope,period_start:'2024-01-01',work_date:'2024-01-01',correction_id:null,evidence:[row]}])
  await select();confirmAction('Approve worked time');expect(await screen.findByRole('status')).toHaveTextContent('No time was approved or paid');expect(screen.getByText(/Frozen run/)).toHaveTextContent(scope);expect(screen.queryByText(/Immutable approval/)).not.toBeInTheDocument()
})

it('reviews evidence and exports a bounded period in the Spanish workspace', async () => {
  jest.mocked(reviewTimesheet).mockResolvedValue({revision,pending:true,ready:false,rows:[{...row,issue:'Open clock-in',end_at:null,minutes:null}]})
  jest.mocked(exportTimesheets).mockResolvedValue([])
  await mount('es')
  expect(screen.queryByRole('heading', {level:1})).not.toBeInTheDocument()
  expect(screen.getByRole('link', {name:'Asistencia'})).toHaveAttribute('href','/attendance')
  expect(screen.getByRole('link', {name:'Ir a la exportación'})).toHaveAttribute('href','#export')
  for (const name of ['Empleado','Sucursal']) fireEvent.change(screen.getByLabelText(name),{target:{value:scope}})
  fireEvent.change(screen.getByLabelText('Fecha local de entrada'),{target:{value:'2024-01-01'}})
  expect(await screen.findByText(/Entrada sin cerrar/)).toBeVisible()
  expect(screen.getByRole('button',{name:'Aprobar horas trabajadas'})).toBeDisabled()
  fireEvent.click(screen.getByText('Referencias de origen'))
  expect(screen.getByText('Corrección del evento de cierre').nextSibling).toHaveTextContent(scope)
  for (const label of ['Fecha inicial','Fecha final']) fireEvent.change(screen.getByLabelText(label),{target:{value:'2024-01-01'}})
  fireEvent.click(screen.getByRole('button',{name:'Descargar CSV'}))
  expect(await screen.findByRole('status')).toHaveTextContent('No hay intervalos aprobados')
})

it('preserves ordinary-week pagination and distinguishes queued days from approvals in Spanish',async()=>{
  mockRpc.mockResolvedValue({data:{next:scope,reviewEmployees:1,approvedDays:2,checkedEmployees:5,pendingAdjustmentDays:3}})
  await mount('es')
  fireEvent.change(screen.getByLabelText('Primer día de la semana contractual'),{target:{value:'2024-01-01'}})
  confirmAction('Validar y aprobar horas ordinarias')
  expect(await screen.findByRole('status')).toHaveTextContent('Días pendientes de ajuste (no aprobados ni pagados): 3')
  confirmAction('Validar siguiente grupo')
  await waitFor(()=>expect(mockRpc).toHaveBeenLastCalledWith('attendance_validate_ordinary_week',{p_site:scope,p_start:'2024-01-01',p_after:scope}))
})
