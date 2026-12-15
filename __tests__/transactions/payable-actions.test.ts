/** @jest-environment node */
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { hasSourceJournal } from '@/app/accounting/source-lifecycle'
import { syncPreviouslyPostedExpense } from '@/app/accounting/ensure'
import { createExpense } from '@/app/transactions/actions'
import { settleExpensePayable } from '@/app/transactions/payable-actions'

jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/app/accounting/source-lifecycle', () => ({ hasSourceJournal: jest.fn() }))
jest.mock('@/app/accounting/ensure', () => ({ syncPreviouslyPostedExpense: jest.fn() }))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const expense = { siteId:id(1), type:'fixed' as const, amount:40, date:'2026-01-01', category:'operating', currency:'USD',
  payable:{vendorCompanyId:id(2),requestId:id(3)} }
const payment = {siteId:id(1), transactionId:id(3), amount:15, requestId:id(4)}
const auth = {getUser:jest.fn()}
const rpc = jest.fn()
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(cookies).mockResolvedValue({get:() => undefined} as any)
  auth.getUser.mockResolvedValue({data:{user:{id:id(5)}}})
  jest.mocked(createClient).mockResolvedValue({auth,rpc})
  rpc.mockImplementation(async name => ({data:name === 'user_can' ? true : name === 'create_expense_payable' ? id(3) : 'posted', error:null}))
})

it('authenticates each intent and passes only the validated source facts to scoped RPCs', async () => {
  expect(await createExpense(expense)).toEqual({data:{id:id(3)},error:null})
  expect(rpc).toHaveBeenCalledWith('user_can',{p_site_id:id(1),p_command:'insert'})
  expect(rpc).toHaveBeenCalledWith('create_expense_payable',expect.objectContaining({p_request_id:id(3),p_site_id:id(1),p_vendor_id:id(2),p_amount:40,p_due_date:null}))
  expect(await settleExpensePayable(payment)).toEqual({error:null})
  expect(auth.getUser).toHaveBeenCalledTimes(2)
  expect(rpc).toHaveBeenCalledWith('user_can',{p_site_id:id(1),p_command:'update'})
  expect(rpc).toHaveBeenCalledWith('settle_expense_payable',{p_request_id:id(4),p_site_id:id(1),p_transaction_id:id(3),p_amount:15})
  expect(syncPreviouslyPostedExpense).toHaveBeenCalledWith(id(3),id(1))
})

it('rejects invalid date, currency, payment state, actor and sub-cent amounts before any RPC', async () => {
  for (const override of [{currency:undefined},{date:'2026-02-31'},{payable:{...expense.payable,dueDate:'2025-12-31'}},
    {payable:{...expense.payable,amountDue:1}},{amount:-1},{amount:1.01e-4},{userId:id(9)}]) {
    expect((await createExpense({...expense,...override} as any)).error).toBeTruthy()
  }
  for (const override of [{amount:Infinity},{amount:0},{amount:0.009},{paidAt:'2020-01-01'},{requestId:'a'}]) {
    expect((await settleExpensePayable({...payment,...override})).error).toBeTruthy()
  }
  expect(rpc).not.toHaveBeenCalled()
})

it('denies a real site under demo cookies, an unauthenticated user and a read-only caller', async () => {
  jest.mocked(cookies).mockResolvedValueOnce({get:() => ({value:'demo-a'})} as any)
  expect((await createExpense(expense)).error).toBeTruthy()
  expect(auth.getUser).not.toHaveBeenCalled()
  auth.getUser.mockResolvedValueOnce({data:{user:null}})
  expect((await settleExpensePayable(payment)).error).toBeTruthy()
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValue({data:false,error:null})
  expect((await createExpense(expense)).error).toBeTruthy()
  expect((await settleExpensePayable(payment)).error).toBeTruthy()
  expect(rpc.mock.calls.map(c => c[0])).toEqual(['user_can','user_can'])
  expect(syncPreviouslyPostedExpense).not.toHaveBeenCalled()
})

it('keeps a successful payment distinct from a failed journal refresh', async () => {
  jest.mocked(syncPreviouslyPostedExpense).mockRejectedValue(new Error('Reconciliation unavailable'))
  expect(await settleExpensePayable(payment)).toEqual({error:null,warning:expect.stringContaining('Payment recorded')})
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:null,error:{message:'Denied'}})
  expect((await settleExpensePayable(payment)).error).toBeTruthy()
  expect(syncPreviouslyPostedExpense).toHaveBeenCalledTimes(1)
})

it('does not publish undocumented or explicitly unpublished expenses during payment', async () => {
  for (const state of ['pending','unpublished']) {
    rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:state})
    expect(await settleExpensePayable(payment)).toEqual({error:null})
  }
  expect(hasSourceJournal).toHaveBeenCalledTimes(1)
  expect(syncPreviouslyPostedExpense).not.toHaveBeenCalled()
})
