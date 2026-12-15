import { fireEvent, render, screen, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { Configuration } from '@/app/payroll/configuration'
import { ContractTemplates } from '@/app/payroll/templates'
import { CutoffControl } from '@/app/payroll/cutoff-control'
import { endContract,assignContract } from '@/app/payroll/actions'
const mockRpc=jest.fn()
jest.mock('@/app/payroll/actions',()=>({endContract:jest.fn(),assignContract:jest.fn()}))
jest.mock('@/lib/supabase/client',()=>({createClient:()=>({rpc:mockRpc})}))
const context={actor:'owner',site:'site'}, reload=jest.fn().mockResolvedValue(undefined)
const data={calendar:{employer:'Example',currency:'USD',zone:'UTC',pay_lag:1,week_start:1},employees:[{id:'employee',name:'Employee',assignments:[{id:'assignment',contract_type:'Permanent',basis:'hourly',rate:18,starts:'2026-10-05',ends:'9999-12-31'}]}]}
const draw=(node:React.ReactNode)=>render(<LocalizationProvider preferredLocale="en"><SWRConfig value={{provider:()=>new Map()}}>{node}</SWRConfig></LocalizationProvider>)
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}))
beforeEach(()=>jest.clearAllMocks())
it('shows the published calendar values, including zero pay lag, without opening the terms editor', () => {
  draw(<Configuration context={context} data={{...data,calendar:{...data.calendar,pay_lag:0}}} reload={reload}/>)
  const calendar = screen.getByRole('table',{name:'Employer and contract configuration'})
  const values = within(calendar).getAllByRole('cell').map(cell => cell.textContent)
  expect(values).toEqual(['Example','USD','UTC','1','0'])
  expect(screen.queryByRole('dialog')).toBeNull()
})
it('shows the retrieved template rules including zero and missing limits without an employee rate', async () => {
  mockRpc.mockResolvedValue({data:[{id:'6a0fdfef-1cb9-4dfc-9106-178300c4df37',label:'Factory week',basis:'hourly',contract_type:'Permanent',daily:480,weekly:2400,daily_cap:0,weekly_cap:null,multiplier:1.75,withholding_pct:2,contribution_pct:3}],error:null})
  draw(<ContractTemplates context={context} data={data} reload={reload}/>)
  const templates = await screen.findByRole('table',{name:'Reusable contract templates'})
  expect(templates).toHaveTextContent('Factory week'); expect(templates).toHaveTextContent('Ordinary minutes: 480 daily / 2400 weekly')
  expect(templates).toHaveTextContent('1.75×; caps (minutes): 0 daily / — weekly; withholding 2% / contribution 3%')
  expect(templates).not.toHaveTextContent('Employee'); expect(templates).not.toHaveTextContent('18')
})
it('ends an assignment without submitting the publish-terms form', async()=>{
  draw(<Configuration context={context} data={data} reload={reload}/>); fireEvent.click(screen.getByText(/Published assignments/)); click('End a published assignment early')
  const dialog=screen.getByRole('dialog'); expect(within(dialog).queryByLabelText('Publication reason')).toBeNull()
  expect(document.querySelector('form form')).toBeNull()
  fireEvent.change(within(dialog).getByRole('combobox'),{target:{value:'assignment'}})
  fireEvent.change(screen.getByLabelText('Revised last effective date'),{target:{value:'2026-11-30'}})
  fireEvent.change(screen.getByLabelText('Reason for early end'),{target:{value:'Replaced terms'}})
  click('Publish early end'); expect(await screen.findByText(/Early end recorded/)).toBeVisible()
  expect(endContract).toHaveBeenCalledWith(context,{contract:'assignment',end:'2026-11-30',reason:'Replaced terms'}); expect(assignContract).not.toHaveBeenCalled()
})
it('publishes a template independently of its assignment form and never treats pending templates as an available selection',async()=>{
  const id='6a0fdfef-1cb9-4dfc-9106-178300c4df37'
  mockRpc.mockImplementation((name:string)=>Promise.resolve({data:name==='payroll_templates'?[]:id,error:null}))
  draw(<ContractTemplates context={context} data={data} reload={reload}/>); expect(screen.getByRole('status',{name:'Loading payroll…'})).toBeVisible()
  expect(screen.queryByLabelText('Template')).toBeNull(); click('Publish template')
  fireEvent.change(screen.getByLabelText('Source assignment'),{target:{value:'assignment'}})
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Standard terms'}})
  click('Publish template'); expect(await screen.findByText('Template published.')).toBeVisible()
  expect(mockRpc).toHaveBeenCalledWith('payroll_template_save',{p_site:'site',p_contract:'assignment',p_label:'Standard terms'})
})
it('does not authorize or disable a cutoff until the separate dialog is confirmed',async()=>{
  mockRpc.mockResolvedValue({error:null}); draw(<CutoffControl siteId="site"/>); click('Disable'); expect(mockRpc).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'}); click('Authorize weekly drafts')
  const input=screen.getByRole('dialog').querySelector('input[type=date]')!
  fireEvent.change(input,{target:{value:'2026-11-02'}}); click('Authorize weekly drafts')
  expect(mockRpc).toHaveBeenCalledWith('payroll_configure_cutoff',{p_site:'site',p_first:'2026-11-02',p_enabled:true})
  await screen.findByRole('status'); click('Disable'); click('Disable'); await screen.findByRole('status')
  expect(mockRpc).toHaveBeenCalledWith('payroll_configure_cutoff',{p_site:'site',p_first:null,p_enabled:false})
})
