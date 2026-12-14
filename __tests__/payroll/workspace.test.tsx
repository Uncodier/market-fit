import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import Page from '@/app/payroll/page'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'
import { PayrollSettings } from '@/app/payroll/settings/payroll-settings'
import LegacySettings from '@/app/payroll/settings/page'
import { redirect } from 'next/navigation'
import type { Run } from '@/app/payroll/run-detail'
import { getPayrollPeriodContext, listPayrollRuns, loadPayroll, reviewPayrollPeriod, recordPayment } from '@/app/payroll/actions'
import { useSite } from '@/app/context/SiteContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import type { ToolbarDateRangePicker } from '@/app/components/ui/toolbar-date-range-picker'

const context = { site: 'test-site', actor: 'test-owner' }
jest.mock('@/app/context/SiteContext', () => ({ useSite: jest.fn() }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useScreenAccess: jest.fn() }))
jest.mock('@/app/components/ui/sticky-header', () => ({ StickyHeader: ({children}:React.PropsWithChildren) => <div>{children}</div> }))
jest.mock('@/app/components/ui/toolbar-date-range-picker', () => ({ ToolbarDateRangePicker: ({onRangeChange,onClear,clearLabel}:React.ComponentProps<typeof ToolbarDateRangePicker>) => <>
  <button type="button" onClick={() => onRangeChange?.(new Date(2026,10,9),new Date(2026,10,15),'custom')}>Select test period</button>
  {onClear && <button type="button" onClick={onClear}>{clearLabel}</button>}
</> }))
jest.mock('@/app/components/navigation/NavigationLink', () => ({ NavigationLink: (props:React.ComponentProps<'a'>) => <a {...props} /> }))
jest.mock('@/app/payroll/actions', () => ({getPayrollPeriodContext:jest.fn(),listPayrollRuns:jest.fn(),loadPayroll:jest.fn(),reviewPayrollPeriod:jest.fn(),recordPayment:jest.fn()}))
jest.mock('next/navigation', () => ({redirect:jest.fn()}))
jest.mock('@/app/payroll/settings/ledger-settings', () => ({LedgerSettings: () => null}))
const draw = (page: React.ReactNode = <Page />, locale = 'es') => render(<SWRConfig value={{provider:() => new Map()}}><LocalizationProvider preferredLocale={locale}><header aria-label="Workspace top bar"><TopBarPrimaryActionsSlot /></header>{page}</LocalizationProvider></SWRConfig>)
const loadLabel = 'Cargar o calcular nómina'
const draft: Run = {
  run:'run-01',state:'draft',revision:'source-revision',remittances:[],snapshot:{employer:'Test employer',currency:'MXN',periodStart:'2026-10-29',periodEnd:'2026-11-08',payDate:'2026-11-10',blocked:false,gross:123.45,net:112.34,contribution:8.5,withholding:11.11,
    employees:[{employee:'employee-01',name:'Test employee',gross:123.45,net:112.34,contribution:8.5,withholding:11.11,issues:[],lines:[]}]},
}
const historyRow = {period:'2026-11-02',periodEnd:'2026-11-08',payDate:'2026-11-10',state:'draft' as const,
  currency:'MXN' as const,employeeCount:1,gross:123.45,net:112.34,withholding:11.11,contribution:8.5}
const historyPage = Array.from({length:26}, (_, i) => ({...historyRow,period:`2026-01-${String(i + 1).padStart(2,'0')}`}))
const openHistory = async () => fireEvent.mouseDown(await screen.findByRole('tab',{name:'Historial'}),{button:0,ctrlKey:false})
const filterHistory = (value: 'draft' | 'closed') => fireEvent.mouseDown(
  within(screen.getByRole('tablist',{name:'Estado'})).getByRole('tab',{name:value === 'draft' ? 'Borrador' : 'Cerrada'}),
  {button:0,ctrlKey:false},
)
beforeEach(() => {
  jest.clearAllMocks()
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:context.site},requestScope:{siteId:context.site,actorId:context.actor}})
  ;(useScreenAccess as jest.Mock).mockReturnValue({isReady:true,isSiteAdmin:true,canAccessNavKey:() => true})
  jest.mocked(loadPayroll).mockResolvedValue({calendar:{employer:'Test employer',currency:'USD',zone:'UTC',pay_lag:0,week_start:1},employees:[]})
  jest.mocked(getPayrollPeriodContext).mockResolvedValue({nextStart:null, latestEnd:"2026-12-01"})
  jest.mocked(listPayrollRuns).mockResolvedValue([])
})
it('shows setup only in settings and does not invent a run before setup', async () => {
  jest.mocked(loadPayroll).mockResolvedValue({calendar:null,employees:[]})
  const view = draw()
  expect(await screen.findByRole('link',{name:'Configuración de nómina'})).toHaveAttribute('href','/settings?tab=payroll')
  expect(screen.queryByLabelText('Razón social del empleador')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', {name:loadLabel})).not.toBeInTheDocument()
  expect(reviewPayrollPeriod).not.toHaveBeenCalled()
  expect(getPayrollPeriodContext).not.toHaveBeenCalled()
  view.unmount(); draw(<PayrollSettings context={context} />)
  fireEvent.click(await screen.findByRole('button',{name:'Crear calendario de nómina'}))
  expect(within(screen.getByRole('dialog')).getByRole('button',{name:'Guardar calendario de nómina'})).toBeVisible()
  expect(await screen.findByLabelText('Razón social del empleador')).toBeVisible()
  expect(screen.getByText('Configuración de nómina',{selector:'h1'})).toBeVisible()
})
it('keeps the legacy payroll settings URL working', () => {
  LegacySettings()
  expect(redirect).toHaveBeenCalledWith('/settings?tab=payroll')
})
it('separates current review from saved payroll totals and opens a saved week', async () => {
  jest.mocked(listPayrollRuns).mockImplementation(async (_scope, state) => state === 'draft'
    ? [] : [{...historyRow,period:'2026-11-09',periodEnd:'2026-11-15',state:'closed'}, ...(state === 'all' ? [historyRow] : [])])
  jest.mocked(reviewPayrollPeriod).mockResolvedValue({...draft,state:'closed'})
  draw()
  expect(await screen.findByRole('tab',{name:'Actual'})).toHaveAttribute('aria-selected','true')
  expect(listPayrollRuns).not.toHaveBeenCalled()
  await openHistory()
  const table = within(await screen.findByRole('table',{name:'Historial de nóminas'}))
  expect(screen.getByRole('tab',{name:'Todos los estados'})).toHaveAttribute('aria-selected','true')
  expect(screen.queryByRole('combobox',{name:'Estado'})).not.toBeInTheDocument()
  const saved = within(table.getByRole('button',{name:/2026-11-02/}).closest('tr')!)
  expect(saved.getByRole('cell',{name:/112,34\s*MXN/})).toBeVisible()
  expect(saved.getByRole('cell',{name:'2026-11-10'})).toBeVisible()
  expect(reviewPayrollPeriod).not.toHaveBeenCalled()
  expect(screen.queryByRole('link',{name:'Contabilidad'})).not.toBeInTheDocument()
  filterHistory('draft')
  expect(await screen.findByText('No hay nóminas con este estado.')).toBeVisible()
  filterHistory('closed')
  fireEvent.click(await screen.findByRole('button',{name:/2026-11-09/}))
  expect(await screen.findByText('run-01')).toBeVisible()
  expect(screen.getByRole('tab',{name:'Actual'})).toHaveAttribute('aria-selected','true')
  expect(screen.queryByRole('table',{name:'Historial de nóminas'})).not.toBeInTheDocument()
  expect(listPayrollRuns).toHaveBeenCalledWith(context,'closed',0)
  expect(reviewPayrollPeriod).toHaveBeenCalledWith(context,'2026-11-09','2026-11-15',null)
})
it('resets the history page when the status changes', async () => {
  jest.mocked(listPayrollRuns).mockImplementation(async (_scope, state, offset) => state === 'all' && offset === 0
    ? historyPage : [])
  draw()
  await openHistory()
  fireEvent.click(await screen.findByRole('button',{name:'Períodos anteriores'}))
  expect(await screen.findByText('No hay nóminas con este estado.')).toBeVisible()
  expect(listPayrollRuns).toHaveBeenCalledWith(context,'all',25)
  filterHistory('closed')
  expect(await screen.findByText('No hay nóminas con este estado.')).toBeVisible()
  expect(listPayrollRuns).toHaveBeenLastCalledWith(context,'closed',0)
  expect(screen.queryByRole('button',{name:'Períodos más recientes'})).not.toBeInTheDocument()
})
it('combines period and status, resetting pagination and allowing the period to be cleared', async () => {
  jest.mocked(listPayrollRuns).mockImplementation(async (_scope, _state, offset, period) => offset === 0 && !period
    ? historyPage : [])
  draw()
  await openHistory()
  fireEvent.click(await screen.findByRole('button',{name:'Períodos anteriores'}))
  expect(await screen.findByText('No hay nóminas con este estado.')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Select test period'}))
  expect(await screen.findByText('No hay nóminas para este período y estado.')).toBeVisible()
  const range = {from:'2026-11-09',to:'2026-11-15'}
  expect(listPayrollRuns).toHaveBeenLastCalledWith(context,'all',0,range)
  filterHistory('closed')
  expect(await screen.findByText('No hay nóminas para este período y estado.')).toBeVisible()
  expect(listPayrollRuns).toHaveBeenLastCalledWith(context,'closed',0,range)
  fireEvent.click(screen.getByRole('button',{name:'Quitar filtro de período'}))
  expect(await screen.findByRole('button',{name:/2026-01-01/})).toBeVisible()
  expect(listPayrollRuns).toHaveBeenLastCalledWith(context,'closed',0)
})
it('does not read payroll when screen access is denied', () => {
  ;(useScreenAccess as jest.Mock).mockReturnValue({isReady:true,isSiteAdmin:true,canAccessNavKey:() => false})
  draw(); expect(screen.getByText(/Se requiere acceso/)).toBeVisible()
  expect(loadPayroll).not.toHaveBeenCalled()
  expect(listPayrollRuns).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', {name:loadLabel})).not.toBeInTheDocument()
})
async function openPeriodPicker() {
  fireEvent.click(await within(screen.getByRole('banner',{name:'Workspace top bar'})).findByRole('button',{name:loadLabel}))
  return within(screen.getByRole('dialog',{name:'Revisar un período de nómina'}))
}
async function loadPeriod() {
  expect(screen.queryByLabelText('Fecha inicial')).not.toBeInTheDocument()
  const dialog = await openPeriodPicker()
  const submit = dialog.getByRole('button',{name:loadLabel})
  fireEvent.click(submit)
  expect(reviewPayrollPeriod).not.toHaveBeenCalled()
  fireEvent.change(dialog.getByLabelText('Fecha inicial'),{target:{value:draft.snapshot.periodStart}})
  fireEvent.change(dialog.getByLabelText('Fecha final (inclusive)'),{target:{value:draft.snapshot.periodEnd}})
  expect(reviewPayrollPeriod).not.toHaveBeenCalled()
  fireEvent.click(submit)
  return screen.findByRole('table',{name:'Nómina por empleado'})
}
it('renders snapshot amounts in source currency, closes against the reviewed revision, and records evidence only on request', async () => {
  jest.mocked(getPayrollPeriodContext).mockResolvedValueOnce({nextStart:null,latestEnd:'2026-12-01'})
    .mockResolvedValue({nextStart:'2026-11-09',latestEnd:'2026-12-01'})
  jest.mocked(reviewPayrollPeriod).mockResolvedValueOnce(draft).mockResolvedValue({...draft,state:'closed'})
  draw(); const table = await loadPeriod()
  expect(within(table).getByText(/112,34\s*MXN/)).toBeVisible()
  expect(screen.queryByText(/USD/)).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/Importe pagado/)).not.toBeInTheDocument()
  const release = within(table).getByRole('button',{name:'Aprobar, cerrar y publicar recibos'})
  expect(release.closest('tfoot')).toBe(table.querySelector('tfoot'))
  fireEvent.click(release)
  expect(screen.getByRole('dialog')).toHaveTextContent(`${draft.snapshot.periodStart} – ${draft.snapshot.periodEnd}`)
  expect(screen.getByRole('dialog')).toHaveTextContent(`Fecha de pago: ${draft.snapshot.payDate}`)
  expect(reviewPayrollPeriod).toHaveBeenCalledWith(context,draft.snapshot.periodStart,draft.snapshot.periodEnd,null)
  expect(reviewPayrollPeriod).toHaveBeenCalledTimes(1)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Aprobar, cerrar y publicar recibos'}))
  expect(reviewPayrollPeriod).toHaveBeenLastCalledWith(context,draft.snapshot.periodStart,draft.snapshot.periodEnd,draft.revision)
  const record = await screen.findByRole('button',{name:'Registrar pago verificado'})
  expect(screen.getByRole('table',{name:'Nómina por empleado'}).querySelector('tfoot')).toBeNull()
  fireEvent.click(record)
  fireEvent.change(await screen.findByLabelText('Importe pagado (MXN)'),{target:{value:'5.00'}})
  fireEvent.change(screen.getByLabelText('Fecha de pago verificada'),{target:{value:'2026-11-10'}})
  fireEvent.change(screen.getByLabelText('Referencia del comprobante'),{target:{value:'ref-test'}})
  expect(recordPayment).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Registrar pago verificado'}))
  expect(recordPayment).toHaveBeenCalledWith(context,{run:draft.run,employee:'employee-01',kind:'wages',amount:5,paid:'2026-11-10',reference:'ref-test'})
  await screen.findByRole('table',{name:'Nómina por empleado'})
  const picker = await openPeriodPicker()
  expect(picker.getByLabelText('Fecha inicial')).toHaveValue('2026-11-09')
  expect(picker.getByLabelText('Fecha inicial')).toHaveAttribute('readonly')
  expect(picker.getByLabelText('Fecha final (inclusive)')).toHaveAttribute('max','2026-12-01')
})
it('allows a first period of up to 366 completed days inclusive without assuming a calendar week', async () => {
  jest.mocked(getPayrollPeriodContext).mockResolvedValue({nextStart:null,latestEnd:'2026-08-01'})
  jest.mocked(reviewPayrollPeriod).mockResolvedValue(draft)
  draw(); const picker = await openPeriodPicker()
  const start = picker.getByLabelText('Fecha inicial'), end = picker.getByLabelText('Fecha final (inclusive)')
  expect(start).not.toHaveAttribute('readonly')
  expect(start).toHaveAttribute('max','2026-08-01')
  fireEvent.change(start,{target:{value:'2024-02-24'}})
  expect(end).toHaveAttribute('min','2024-02-24'); expect(end).toHaveAttribute('max','2025-02-23')
  const submit = picker.getByRole('button',{name:loadLabel})
  for (const invalid of ['2024-02-23','2025-02-24']) {
    fireEvent.change(end,{target:{value:invalid}}); fireEvent.click(submit)
    expect(reviewPayrollPeriod).not.toHaveBeenCalled()
  }
  fireEvent.change(end,{target:{value:'2025-02-23'}}); fireEvent.click(submit)
  expect(await screen.findByRole('table',{name:'Nómina por empleado'})).toBeVisible()
  expect(reviewPayrollPeriod).toHaveBeenCalledWith(context,'2024-02-24','2025-02-23',null)
})
it('keeps history available when the next period has no completed days', async () => {
  jest.mocked(getPayrollPeriodContext).mockResolvedValue({nextStart:'2026-08-02',latestEnd:'2026-08-01'})
  draw(); expect(await screen.findByText(/El próximo período comienza el 2026-08-02/)).toBeVisible()
  expect(screen.getByRole('button',{name:loadLabel})).toBeDisabled()
  await openHistory(); expect(await screen.findByText('No hay nóminas con este estado.')).toBeVisible()
  expect(reviewPayrollPeriod).not.toHaveBeenCalled()
})
it('keeps the blocked draft and its reviewed week when a new selection is canceled', async () => {
  jest.mocked(reviewPayrollPeriod).mockResolvedValue({...draft,snapshot:{...draft.snapshot,blocked:true,employees:[{...draft.snapshot.employees[0],issues:['Missing effective contract']}]}})
  draw(); const table = await loadPeriod()
  expect(within(table).getByRole('button',{name:'Aprobar, cerrar y publicar recibos'})).toBeDisabled()
  expect(within(table).getByText('Completa la información pendiente antes de cerrar.').closest('tfoot')).toBe(table.querySelector('tfoot'))
  fireEvent.click(screen.getByText('Test employee')); expect(screen.getByText('Falta un contrato vigente')).toBeVisible()
  fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'})
  const dialog = await openPeriodPicker()
  fireEvent.change(dialog.getByLabelText('Fecha inicial'),{target:{value:'2026-11-09'}})
  fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'})
  expect(screen.getByRole('table',{name:'Nómina por empleado'})).toBeVisible()
  expect(reviewPayrollPeriod).toHaveBeenCalledTimes(1)
  expect((await openPeriodPicker()).getByLabelText('Fecha inicial')).toHaveValue(draft.snapshot.periodStart)
})
it('does not substitute an empty run, zero amounts or a failed access read with a loading state', async () => {
  const access = useScreenAccess as jest.Mock
  access.mockReturnValue({isReady:false,screenScopeStatus:'loading'}); let view=draw()
  expect(screen.getByRole('status',{name:'Comprobando acceso…'})).toHaveAttribute('aria-busy','true')
  expect(loadPayroll).not.toHaveBeenCalled(); view.unmount()
  access.mockReturnValue({isReady:false,screenScopeStatus:'unavailable'}); view=draw()
  expect(screen.getByRole('alert')).toBeVisible(); expect(screen.queryByRole('status')).toBeNull(); view.unmount()
  access.mockReturnValue({isReady:true,isSiteAdmin:true,canAccessNavKey:()=>true})
  let reject!: () => void
  jest.mocked(reviewPayrollPeriod).mockImplementationOnce(() => new Promise((_,r)=>{reject=r})); draw()
  const dialog = await openPeriodPicker()
  fireEvent.change(dialog.getByLabelText('Fecha inicial'),{target:{value:draft.snapshot.periodStart}})
  fireEvent.change(dialog.getByLabelText('Fecha final (inclusive)'),{target:{value:draft.snapshot.periodEnd}})
  fireEvent.click(dialog.getByRole('button',{name:loadLabel}))
  expect(dialog.getByRole('button',{name:loadLabel})).toBeDisabled()
  expect(screen.queryByRole('table')).toBeNull(); expect(screen.queryByText(/MXN|USD/)).toBeNull()
  reject(); expect(await dialog.findByRole('alert')).toBeVisible(); expect(screen.queryByRole('status')).toBeNull()
  expect(dialog.getByLabelText('Fecha inicial')).toHaveValue(draft.snapshot.periodStart)
})
it('retires an open employee dialog and its private snapshot when the selected site changes',async()=>{
  jest.mocked(reviewPayrollPeriod).mockResolvedValue(draft)
  const value={provider:()=>new Map()}
  const tree=()=> <SWRConfig value={value}><LocalizationProvider preferredLocale="es"><header aria-label="Workspace top bar"><TopBarPrimaryActionsSlot /></header><Page/></LocalizationProvider></SWRConfig>
  const view=render(tree()); await loadPeriod(); fireEvent.click(screen.getByText('Test employee'))
  expect(screen.getByRole('dialog',{name:'Test employee'})).toBeVisible()
  let finish!: (value: Awaited<ReturnType<typeof loadPayroll>>)=>void
  jest.mocked(loadPayroll).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:'other-site'},requestScope:{siteId:'other-site',actorId:context.actor}})
  view.rerender(tree()); expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText(/Test employee|112,34/)).toBeNull()
  expect(screen.getByRole('status',{name:'Cargando nómina…'})).toBeVisible()
  await act(async()=>finish({calendar:null,employees:[]})); expect(await screen.findByRole('link',{name:'Configuración de nómina'})).toBeVisible()
})
