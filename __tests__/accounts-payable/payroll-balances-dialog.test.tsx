import { act, fireEvent, render as renderUi, screen, waitFor, within } from '@testing-library/react'
import { PayrollObligations } from '@/app/accounts-payable/components/PayrollObligations'

import { LocalizationProvider } from '@/app/context/LocalizationContext'
const render = (ui:React.ReactElement) => renderUi(ui, {wrapper:LocalizationProvider})

const mockRpc = jest.fn()
jest.mock('@/lib/supabase/client', () => ({createClient: () => ({rpc: mockRpc})}))
jest.mock('@/app/components/navigation/NavigationLink', () => ({NavigationLink: (props: React.ComponentProps<'a'>) => <a {...props}/>}))
const open = () => fireEvent.click(screen.getByRole('button',{name:'Payroll balances · restricted'}))
const row = {run_id:'b2c1d491-a0aa-4c56-9fa0-5731520e87db', period_start:'2026-11-02', currency:'USD',kind:'wages',outstanding:80,due_date:null,employee_name:'Private name'}
beforeEach(() => mockRpc.mockReset())

it('shows only the closed demo balances without an RPC', async () => {
  render(<PayrollObligations siteId="demo-habituall" actorId="demo-preview"/>); open()
  const rows = await screen.findAllByRole('listitem')
  expect(rows).toHaveLength(3)
  expect(screen.getByText(/Net wages.*900\.00/)).toBeVisible()
  expect(mockRpc).not.toHaveBeenCalled()
})

it('only reads on open; discards an old scope and distinguishes pending, error and empty', async () => {
  let finish!: (r: unknown) => void
  mockRpc.mockImplementationOnce(() => new Promise(resolve => {finish=resolve}))
  const view=render(<PayrollObligations siteId="one" actorId="owner"/>)
  expect(mockRpc).not.toHaveBeenCalled(); open()
  expect(screen.getByRole('status',{name:'Loading payroll balances…'})).toHaveAttribute('aria-busy','true')
  expect(screen.queryByText(/no outstanding/i)).not.toBeInTheDocument()
  view.rerender(<PayrollObligations siteId="two" actorId="owner-two"/>)
  await act(async () => finish({data:[row],error:null}))
  expect(screen.queryByRole('dialog')).toBeNull(); expect(screen.queryByText(/80\.00/)).toBeNull()
  mockRpc.mockResolvedValueOnce({error:{message:'denied'}}); open()
  expect(await screen.findByRole('alert')).toHaveTextContent('unavailable')
  expect(screen.queryByText(/no outstanding/i)).toBeNull()
  fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'})
  mockRpc.mockResolvedValueOnce({data:[],error:null}); open()
  expect(await screen.findByText('No outstanding payroll obligations on this page.')).toBeVisible()
  expect(mockRpc).toHaveBeenLastCalledWith('payroll_open_obligations',{p_site:'two',p_offset:0})
})
it('pages aggregates without exposing employee or run identifiers, and resets on close', async () => {
  mockRpc.mockResolvedValueOnce({data:Array.from({length:50},(_,i)=>({...row,run_id:`b2c1d491-a0aa-4c56-9fa0-${String(i).padStart(12,'0')}`}))})
    .mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:[row]})
  render(<PayrollObligations siteId="one" actorId="owner"/>); open()
  expect(await screen.findAllByRole('listitem')).toHaveLength(50)
  expect(screen.queryByText(/Private name|b2c1d491/)).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Next'})); expect(await screen.findByText(/No outstanding/)).toBeVisible()
  expect(mockRpc).toHaveBeenLastCalledWith('payroll_open_obligations',{p_site:'one',p_offset:50})
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Close'}))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); open()
  expect(await screen.findByText(/Net wages.*80\.00.*Due date not specified/)).toBeVisible()
  expect(mockRpc).toHaveBeenLastCalledWith('payroll_open_obligations',{p_site:'one',p_offset:0})
})
