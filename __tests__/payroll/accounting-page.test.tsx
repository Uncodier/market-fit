import '@testing-library/jest-dom'
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import Page from '@/app/payroll/accounting/page'
import { LedgerSettings } from '@/app/payroll/settings/ledger-settings'
import * as api from '@/app/payroll/accounting/actions'
import { getAllAccounts } from '@/app/accounting/chart'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { useSite } from '@/app/context/SiteContext'

jest.mock('@/app/components/ui/sticky-header', () => ({StickyHeader:({children}:React.PropsWithChildren) => <div>{children}</div>}))
jest.mock('@/app/context/SiteContext', () => ({ useSite:jest.fn() }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useScreenAccess:() => ({isReady:true,isSiteAdmin:true,canAccessNavKey:() => true}) }))
jest.mock('@/app/components/navigation/NavigationLink', () => ({NavigationLink:({href,children}:React.ComponentProps<'a'>) => <a href={href}>{children}</a>}))
jest.mock('@/app/accounting/chart', () => ({ getAllAccounts:jest.fn() }))
jest.mock('@/app/payroll/accounting/actions', () => ({ getPayrollAccounting:jest.fn(),getClosedPayrollRuns:jest.fn(),postPayrollJournals:jest.fn(),configurePayrollAccounts:jest.fn(),lockPayrollPeriod:jest.fn() }))
const context = {site:'site',actor:'owner'}
const draw = (page = <Page/>) => render(<SWRConfig value={{provider:() => new Map()}}><LocalizationProvider preferredLocale="en">{page}</LocalizationProvider></SWRConfig>)
beforeEach(() => {
  jest.clearAllMocks(); (useSite as jest.Mock).mockReturnValue({currentSite:{id:context.site},requestScope:{actorId:context.actor,siteId:context.site}})
})
it('skips all reads when the selected site and request scope disagree', () => {
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:'other'},requestScope:{actorId:context.actor,siteId:context.site}})
  draw(); expect(screen.getByText('Unrestricted payroll owner access required.')).toBeVisible()
  expect(api.getPayrollAccounting).not.toHaveBeenCalled(); expect(getAllAccounts).not.toHaveBeenCalled()
})
it('posts only an explicitly selected closed run, and displays its linked journals', async () => {
  jest.mocked(api.getPayrollAccounting).mockResolvedValue({ mapping:{gross:'1',employer:'2',wages:'3',withholding:'4',contribution:'5',cash:'6'},lockedThrough:'2023-12-31' })
  jest.mocked(api.getClosedPayrollRuns).mockResolvedValue([{id:'closed-id',period:'2024-01-01',currency:'USD',gross:200}])
  jest.mocked(getAllAccounts).mockResolvedValue([])
  jest.mocked(api.postPayrollJournals).mockResolvedValue({accrual:'accrual-id',settlements:['settlement-id']})
  draw(); const select = await screen.findByLabelText('Closed period starting'); expect(api.postPayrollJournals).not.toHaveBeenCalled()
  expect(screen.getByRole('link',{name:'View payroll in financial reports'})).toHaveAttribute('href','/finance?source=payroll')
  expect(screen.queryByRole('button',{name:'Save mapping'})).not.toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Lock payroll period'})).not.toBeInTheDocument()
  expect(getAllAccounts).not.toHaveBeenCalled()
  expect(screen.getByText('Locked through 2023-12-31.')).toBeVisible()
  fireEvent.change(select,{target:{value:'closed-id'}})
  expect(screen.getByText(/USD\s*200\.00/,{selector:'p'})).toBeVisible()
  fireEvent.click(screen.getByText('Post aggregate journals'))
  expect(api.postPayrollJournals).not.toHaveBeenCalled()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Post aggregate journals'}))
  expect(await screen.findByText('Accrual journal: accrual-id')).toBeVisible(); expect(screen.getByText('settlement-id')).toBeVisible()
  expect(api.postPayrollJournals).toHaveBeenCalledWith(context,'closed-id')
  fireEvent.change(select,{target:{value:''}}); expect(screen.queryByText('settlement-id')).toBeNull()
})
it('does not read the account chart when owner accounting authorization fails', async () => {
  jest.mocked(api.getPayrollAccounting).mockRejectedValue(new Error('denied'))
  draw(<LedgerSettings context={context} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Payroll accounting unavailable')
  expect(getAllAccounts).not.toHaveBeenCalled()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
it('points to Settings and disables posting when accounts have not been mapped', async () => {
  jest.mocked(api.getPayrollAccounting).mockResolvedValue({mapping:null,lockedThrough:null})
  jest.mocked(api.getClosedPayrollRuns).mockResolvedValue([{id:'closed-id',period:'2026-11-02',currency:'USD',gross:200}])
  draw()
  expect(await screen.findByRole('link',{name:/map payroll accounts/i})).toHaveAttribute('href','/settings?tab=payroll-accounting')
  expect(screen.getByRole('button',{name:'Post aggregate journals'})).toBeDisabled()
  expect(api.postPayrollJournals).not.toHaveBeenCalled()
})
it('saves the six typed account mappings and requires confirmation for a posting lock in Settings', async () => {
  const mapping = {gross:'600',employer:'601',wages:'200',withholding:'201',contribution:'202',cash:'100'}
  jest.mocked(api.getPayrollAccounting).mockResolvedValue({mapping,lockedThrough:'2026-11-01'})
  jest.mocked(getAllAccounts).mockResolvedValue([...Object.values(mapping),'602'].map(code => ({
    siteId:context.site,id:code,code,key:null,label:`Account ${code}`,system:false,active:true,createdAt:'',updatedAt:'',
    type:code.startsWith('6') ? 'expense' : code.startsWith('2') ? 'liability' : 'asset',
  })))
  draw(<LedgerSettings context={context} />)
  const mappings = await screen.findByRole('table',{name:'Payroll account mapping'})
  expect(within(mappings).getAllByRole('row')).toHaveLength(6)
  const selects = within(mappings).getAllByRole('combobox')
  Object.values(mapping).forEach((code, i) => expect(selects[i]).toHaveValue(code))
  const save = () => screen.getByRole('button',{name:'Save mapping'})
  expect(save()).toBeVisible()
  expect(save()).toBeDisabled()
  fireEvent.change(selects[0],{target:{value:'601'}})
  expect(save()).toBeDisabled()
  fireEvent.change(selects[0],{target:{value:'600'}})
  expect(save()).toBeDisabled()
  expect(screen.getByText('Locked through 2026-11-01.')).toBeVisible()
  fireEvent.change(selects[0],{target:{value:'602'}})
  expect(api.configurePayrollAccounts).not.toHaveBeenCalled()
  const updated = {...mapping,gross:'602'}
  jest.mocked(api.getPayrollAccounting).mockResolvedValue({mapping:updated,lockedThrough:'2026-11-01'})
  expect(save()).toBeEnabled()
  fireEvent.click(save())
  expect(await screen.findByText('Accounts saved for new accruals.')).toBeVisible()
  expect(api.configurePayrollAccounts).toHaveBeenCalledWith(context,updated)
  expect(save()).toBeDisabled()
  expect(selects[0]).toHaveValue('602')
  fireEvent.click(within(document.getElementById('payroll-period-lock')!).getByRole('button',{name:'Lock payroll posting dates'}))
  const date = screen.getByLabelText('Lock through (inclusive)')
  expect(date).toHaveAttribute('min','2026-11-01')
  fireEvent.change(date,{target:{value:'2026-11-08'}})
  const lock = screen.getByRole('button',{name:'Lock payroll period'})
  fireEvent.click(lock); expect(api.lockPayrollPeriod).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('checkbox')); fireEvent.click(lock)
  expect(await screen.findByText('Payroll posting lock saved.')).toBeVisible()
  expect(api.lockPayrollPeriod).toHaveBeenCalledWith(context,'2026-11-08')
  expect(api.getClosedPayrollRuns).not.toHaveBeenCalled()
  expect(api.postPayrollJournals).not.toHaveBeenCalled()
})
it('lists each unmapped role without guessing an account', async () => {
  jest.mocked(api.getPayrollAccounting).mockResolvedValue({mapping:null,lockedThrough:null})
  jest.mocked(getAllAccounts).mockResolvedValue([])
  draw(<LedgerSettings context={context}/>)
  expect(await screen.findAllByText('Not mapped')).toHaveLength(6)
  expect(screen.getByText('No payroll posting dates are locked.')).toBeVisible()
  expect(api.getClosedPayrollRuns).not.toHaveBeenCalled()
})
it('keeps empty and pending closed-period results distinct and never posts either', async () => {
  jest.mocked(api.getPayrollAccounting).mockResolvedValue({mapping:null,lockedThrough:null})
  let finish!: (rows: [])=>void
  jest.mocked(api.getClosedPayrollRuns).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
  draw(); expect(screen.getByRole('status',{name:'Loading payroll accounting…'})).toHaveAttribute('aria-busy','true')
  expect(screen.queryByText('No closed runs on this page.')).toBeNull()
  await waitFor(()=>expect(api.getClosedPayrollRuns).toHaveBeenCalled()); finish([])
  expect(await screen.findByText('No closed runs on this page.')).toBeVisible()
  expect(screen.getByRole('button',{name:'Post aggregate journals'})).toBeDisabled()
  expect(api.postPayrollJournals).not.toHaveBeenCalled()
})
