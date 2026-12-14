import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import PayrollPage from '@/app/payroll/page'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'
import PostingPage from '@/app/payroll/accounting/page'
import { PayrollSettings } from '@/app/payroll/settings/payroll-settings'
import { LedgerSettings } from '@/app/payroll/settings/ledger-settings'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { demoApprovedWeek, getWorkforceDemo } from '@/lib/demo-data/workforce'
import { demoPayrollRun } from '@/app/payroll/demo-runs'
import { demoPayrollMapping } from '@/app/payroll/demo-accounts'
import { useSite } from '@/app/context/SiteContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import * as payroll from '@/app/payroll/actions'
import * as posting from '@/app/payroll/accounting/actions'
import { getAllAccounts } from '@/app/accounting/chart'
import { createClient } from '@/lib/supabase/client'

jest.mock('@/app/context/SiteContext', () => ({useSite: jest.fn()}))
jest.mock('@/app/context/ScreenAccessContext', () => ({useScreenAccess: jest.fn()}))
jest.mock('@/app/components/ui/sticky-header', () => ({StickyHeader: ({children}: React.PropsWithChildren) => <header>{children}</header>}))
jest.mock('@/app/components/navigation/NavigationLink', () => ({NavigationLink: (props: React.ComponentProps<'a'>) => <a {...props} />}))
jest.mock('@/app/payroll/actions', () => ({listPayrollRuns:jest.fn(), loadPayroll:jest.fn(), reviewPayrollPeriod:jest.fn(), getPayrollPeriodContext:jest.fn(), recordPayment:jest.fn(), saveCalendar:jest.fn(), assignContract:jest.fn(), endContract:jest.fn()}))
jest.mock('@/app/payroll/accounting/actions', () => ({getClosedPayrollRuns:jest.fn(), getPayrollAccounting:jest.fn(), postPayrollJournals:jest.fn(), lockPayrollPeriod:jest.fn(), configurePayrollAccounts:jest.fn()}))
jest.mock('@/app/accounting/chart', () => ({getAllAccounts: jest.fn()}))
jest.mock('@/lib/supabase/client', () => ({createClient: jest.fn()}))

const demo = getWorkforceDemo('demo-ecom-es-456')!
const context = {site: demo.siteId, actor: 'demo-viewer', demo}
const draw = (node: React.ReactNode) => render(<SWRConfig value={{provider:()=>new Map()}}><LocalizationProvider preferredLocale="en"><header aria-label="Workspace top bar"><TopBarPrimaryActionsSlot /></header>{node}</LocalizationProvider></SWRConfig>)

function expectReadOnlySettings(indexTargets: Array<[string, string]>) {
  const index = screen.getByRole('navigation', {name:'On This Page'})
  for (const [name, id] of indexTargets) {
    const target = document.getElementById(id)!
    target.scrollIntoView = jest.fn()
    fireEvent.click(within(index).getByRole('button', {name}))
    expect(target.scrollIntoView).toHaveBeenCalled()
  }
  const indexTrigger = screen.getByRole('button', {name:'On This Page'})
  for (const button of screen.getAllByRole('button')) {
    if (!index.contains(button) && button !== indexTrigger) expect(button).toBeDisabled()
  }
}
beforeEach(() => {
  localStorage.setItem('currentSiteId', demo.siteId)
  jest.clearAllMocks()
  ;(useSite as jest.Mock).mockReturnValue({currentSite: {id: demo.siteId}})
  ;(useScreenAccess as jest.Mock).mockReturnValue({isReady:true,isSiteAdmin:false,screenScopeStatus:'loading',canAccessNavKey:()=>true})
})
afterEach(() => {
  localStorage.removeItem('currentSiteId')
  for (const call of [payroll.listPayrollRuns, payroll.loadPayroll, payroll.reviewPayrollPeriod, payroll.getPayrollPeriodContext, payroll.recordPayment, payroll.saveCalendar, payroll.assignContract, payroll.endContract,
    posting.getClosedPayrollRuns, posting.getPayrollAccounting, posting.configurePayrollAccounts, posting.lockPayrollPeriod, posting.postPayrollJournals,
    getAllAccounts, createClient]) expect(call).not.toHaveBeenCalled()
})

it('starts on the blocked demo week, opens evidence and loads the paid closed week from the top bar without performing a review', async () => {
  draw(<PayrollPage/>)
  expect(screen.queryByText(/Read-only payroll demo/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Internal weekly calculations only/)).not.toBeInTheDocument()
  expect(screen.queryByRole('link', {name:'Payroll settings'})).not.toBeInTheDocument()
  expect(screen.queryByRole('link', {name:'Payroll accounting settings'})).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Pay period')).not.toBeInTheDocument()
  expect(screen.getByRole('button', {name:'Approve, close and release slips'})).toBeDisabled()
  const unresolved = demoApprovedWeek(demo, demo.draftStart).find(row => !row.approvalId)!
  fireEvent.click(screen.getByRole('button',{name:unresolved.employee.name}))
  expect(screen.getByRole('dialog')).toHaveTextContent(/unapproved|unresolved/i)
  fireEvent.keyDown(screen.getByRole('dialog'), {key:'Escape'})
  const trigger = await within(screen.getByRole('banner', {name:'Workspace top bar'})).findByRole('button', {name:'Load or calculate run'})
  fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog', {name:'Review a pay period'})
  const week = within(dialog).getByLabelText('Pay period')
  expect(dialog).toHaveTextContent('This read-only demo includes two sample periods.')
  expect(within(week).getByText(`${demo.closedStart} – ${demo.closedEnd} · Closed`)).toBeVisible()
  expect(week).toHaveValue(demo.draftStart)
  fireEvent.change(week, {target:{value:demo.closedStart}})
  expect(screen.queryByText(demo.closedRunId)).not.toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', {name:'Load or calculate run'}))
  expect(await screen.findByText(demo.closedRunId)).toBeVisible()
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
  expect(screen.getAllByText(/EUR\s*2,000\.00/).length).toBeGreaterThan(0)
  expect(screen.getByText(`DEMO-WAGES-${demo.paidOn}`, {exact:false})).toHaveTextContent(demo.paidOn)
  expect(screen.getByRole('button', {name:'Record verified payment'})).toBeDisabled()
  const run = demoPayrollRun(demo, demo.closedStart)!
  expect(run.snapshot).toMatchObject({gross:2000, withholding:200, net:1800, contribution:100, currency:'EUR'})
  expect(run.snapshot.employees.map(e => e.net)).toEqual([900,900])
  expect(run.remittances).toEqual([expect.objectContaining({amount:900, employee_id:demo.employees[0].id})])
})

it('filters demo history by status without a live read', () => {
  draw(<PayrollPage/>)
  fireEvent.mouseDown(screen.getByRole('tab', {name:'History'}), {button:0,ctrlKey:false})
  fireEvent.mouseDown(screen.getByRole('tab', {name:'Closed'}), {button:0,ctrlKey:false})
  const table = within(screen.getByRole('table', {name:'Payroll history'}))
  expect(table.queryByRole('button', {name:new RegExp(demo.draftStart)})).not.toBeInTheDocument()
  expect(table.getByRole('cell', {name:/EUR\s+1,800\.00/})).toBeVisible()
  fireEvent.click(table.getByRole('button', {name:new RegExp(demo.closedStart)}))
  expect(screen.getByText(demo.closedRunId)).toBeVisible()
})

it('offers the closed week and ledger links, not a posting action', () => {
  draw(<PostingPage/>)
  expect(within(screen.getByRole('banner', {name:'Workspace top bar'})).queryByRole('button', {name:'Load or calculate run'})).not.toBeInTheDocument()
  expect(screen.getByLabelText('Closed period starting')).toHaveValue(demo.closedRunId)
  expect(screen.getByRole('button',{name:'Post aggregate journals'})).toBeDisabled()
  expect(screen.queryByRole('link',{name:'Accounting'})).not.toBeInTheDocument()
  expect(screen.queryByRole('link', {name:'Payroll accounting settings'})).not.toBeInTheDocument()
  expect(screen.getByRole('link',{name:'View accounting journals'})).toHaveAttribute('href','/accounting/entries?source=payroll')
})

it('shows the configured calendar, assignments, templates and locked controls', () => {
  draw(<PayrollSettings context={context}/>)
  expect(screen.queryByText(/Read-only payroll demo/)).not.toBeInTheDocument()
  expect(screen.getByRole('link',{name:'Payroll accounting'})).toHaveAttribute('href','/payroll/accounting')
  expect(screen.getByRole('table',{name:'Employer and contract configuration'})).toHaveTextContent(demo.employer)
  expect(screen.getByRole('table',{name:'Reusable contract templates'})).toHaveTextContent('Standard hourly week')
  fireEvent.click(screen.getByText(/Published assignments/))
  expect(screen.getByText(demo.employees[0].name)).toBeVisible()
  expectReadOnlySettings([
    ['Employer and contract configuration', 'payroll-configuration'],
    ['Reusable contract templates', 'payroll-contract-templates'],
    ['Automatic draft preparation', 'payroll-cutoff'],
  ])
})

it('shows the six mapped accounts without requesting the chart or allowing locks', () => {
  draw(<LedgerSettings context={context}/>)
  expect(screen.queryByText(/Read-only payroll demo/)).not.toBeInTheDocument()
  const mapping = within(screen.getByRole('table',{name:'Payroll account mapping'}))
  const selects = mapping.getAllByRole('combobox')
  Object.values(demoPayrollMapping).forEach((code, index) => {
    expect(selects[index]).toHaveValue(code)
    expect(selects[index]).toBeDisabled()
  })
  expect(screen.queryByRole('button',{name:'Save mapping'})).toBeNull()
  expectReadOnlySettings([
    ['Payroll account mapping', 'payroll-account-mapping'],
    ['Lock payroll posting dates', 'payroll-period-lock'],
  ])
})

it('denies unknown demo IDs without falling back to a real read', () => {
  localStorage.setItem('currentSiteId', 'demo-unknown')
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:'demo-unknown'}})
  draw(<PayrollPage/>)
  expect(screen.getByText('Unrestricted payroll owner access required.')).toBeVisible()
  expect(screen.queryByRole('button', {name:'Load or calculate run'})).not.toBeInTheDocument()
})

it.each(['demo-saas-en-123', 'real-site'])('does not mount payroll for stale site %s while the selected demo changes', staleSite => {
  ;(useScreenAccess as jest.Mock).mockReturnValue({isReady:true,isSiteAdmin:true,screenScopeStatus:'ready',canAccessNavKey:()=>true})
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:staleSite}, requestScope:{siteId:staleSite,actorId:'owner'}})
  draw(<PayrollPage/>)
  expect(screen.queryByText(demo.employer)).toBeNull()
  expect(screen.getByText('Unrestricted payroll owner access required.')).toBeVisible()
})