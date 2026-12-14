import '@testing-library/jest-dom'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { fireEvent, render, within, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { RemoteCheckout } from '@/app/clock/remote/remote-checkout'
import { WorkforcePolicies } from '@/app/attendance/policies/workforce-policies'
import { confirmRemoteCheckout, getRemoteStatus, getWorkforceRule, saveWorkforceRule } from '@/app/attendance/policies/actions'

jest.mock('@/app/attendance/policies/actions',()=>({confirmRemoteCheckout:jest.fn(),getRemoteStatus:jest.fn(),getWorkforceRule:jest.fn(),saveWorkforceRule:jest.fn()}))
const scope={siteId:'site',actorId:'worker'}, open={available:true as const,openingId:'open',ruleId:'rule',branchName:'North',timeZone:'America/Chicago'}
const mount=(node:React.ReactNode)=>render(<LocalizationProvider preferredLocale="en"><SWRConfig value={{provider:()=>new Map(),shouldRetryOnError:false,dedupingInterval:0}}>{node}</SWRConfig></LocalizationProvider>)
beforeEach(()=>jest.clearAllMocks())
it('never offers remote checkout without an eligible open shift',async()=>{
  jest.mocked(getRemoteStatus).mockResolvedValue({available:false})
  mount(<RemoteCheckout {...scope} onRecorded={jest.fn()}/>);await waitFor(()=>expect(getRemoteStatus).toHaveBeenCalled())
  expect(screen.queryByRole('button')).not.toBeInTheDocument();expect(confirmRemoteCheckout).not.toHaveBeenCalled()
})
it('requires explicit confirmation, uses the same operation on retry and shows the server receipt',async()=>{
  const refresh=jest.fn(), gps=jest.fn();Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:gps}})
  jest.mocked(getRemoteStatus).mockResolvedValue(open)
  Object.defineProperty(crypto,'randomUUID',{value:()=> 'operation',configurable:true})
  jest.mocked(confirmRemoteCheckout).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({siteId:'site',locationId:'north',employeeId:'emp',channel:'remote_web',presenceResult:'remote_authorized',action:'out',id:'receipt-id',recordedAt:'2026-01-15T12:00:00Z',status:'confirmed',version:1,timeZone:'America/Chicago'})
  mount(<RemoteCheckout {...scope} onRecorded={refresh}/>);const button=await screen.findByRole('button',{name:'Confirm remote checkout'})
  expect(confirmRemoteCheckout).not.toHaveBeenCalled();fireEvent.click(button)
  expect(await screen.findByRole('status')).toHaveTextContent(/not confirmed/);await waitFor(()=>expect(button).toBeEnabled());fireEvent.click(button)
  await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent(/confirmed at.*America\/Chicago.*receipt-id/))
  expect(gps).not.toHaveBeenCalled();expect(refresh).toHaveBeenCalledTimes(2)
  for(const [args] of jest.mocked(confirmRemoteCheckout).mock.calls)expect(args).toEqual({siteId:'site',ruleId:'rule',openingId:'open',requestId:'operation'})
})
it('makes an explicit versioned department override without silently changing the site default',async()=>{
  jest.mocked(getWorkforceRule).mockResolvedValue({id:null,entry:null,exit:null});jest.mocked(saveWorkforceRule).mockResolvedValue({id:'rule',entry:'base',exit:'remote'})
  mount(<WorkforcePolicies {...scope} locationId={null}/>);await screen.findByText(/No override for this scope/)
  fireEvent.change(screen.getByRole('textbox',{name:/Department/}),{target:{value:'Field'}});fireEvent.click(screen.getByRole('button',{name:'Select scope'}))
  await screen.findByText('Department: Field');await screen.findByText(/No override for this scope/);expect(saveWorkforceRule).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('On-site entry'),{target:{value:'base'}});fireEvent.change(screen.getByLabelText('Checkout options'),{target:{value:'remote'}})
  const save = screen.getByRole('button',{name:'Save policy'})
  expect(save.closest('.border-t')).toHaveClass('justify-end', 'bg-muted/30')
  fireEvent.click(save);await screen.findByText('Policy saved.')
  expect(saveWorkforceRule).toHaveBeenCalledWith({siteId:'site',branchId:null,department:'Field',id:null,entry:'base',exit:'remote'})
})

it('removes only the selected branch override in Spanish', async () => {
  jest.mocked(getWorkforceRule).mockResolvedValue({id:'version',entry:'assigned',exit:'same'})
  jest.mocked(saveWorkforceRule).mockResolvedValue({id:null,entry:null,exit:null})
  render(<LocalizationProvider preferredLocale="es"><SWRConfig value={{provider:()=>new Map()}}>
    <WorkforcePolicies {...scope} locationId="north" />
  </SWRConfig></LocalizationProvider>)
  fireEvent.click(await screen.findByRole('button',{name:'Quitar regla específica'}))
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Quitar regla específica'}))
  expect(await screen.findByText('Política guardada.')).toBeVisible()
  expect(saveWorkforceRule).toHaveBeenCalledWith({siteId:'site',branchId:'north',department:null,id:'version',entry:null,exit:null})
})
