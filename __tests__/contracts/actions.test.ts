/** @jest-environment node */
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { contractCustomers, listContracts, readContract, saveContract } from '@/app/contracts/actions'

jest.mock('next/headers',()=>({cookies:jest.fn()}))
jest.mock('server-only',()=>({}),{virtual:true})
jest.mock('@/lib/supabase/server',()=>({createClient:jest.fn()}))
jest.mock('@/app/subscriptions/actions',()=>({getSubscriptionDetail:jest.fn()}))
const actor='00000000-0000-4000-8000-000000000001'
const scope={actor,site:'00000000-0000-4000-8000-000000000002',demo:false as const}
const filters={q:'',page:1,status:'all' as const,sort:'newest' as const}
const draft={id:null,revision:0,lead_id:actor,title:'Agreement',body:'',status:'draft' as const,recipients:[],renewal:null,
  quotation_id:null,subscription_id:null,deal_id:null}

beforeEach(()=>jest.clearAllMocks())
test('demo sessions cannot invoke live reads or writes even with real UUIDs',async()=>{
  jest.mocked(cookies).mockResolvedValue({has:()=>true} as unknown as Awaited<ReturnType<typeof cookies>>)
  const replies=await Promise.all([listContracts(scope,filters),saveContract(scope,draft),readContract(scope,actor),contractCustomers(scope,'')])
  expect(replies.every(r=>r.error)).toBe(true)
  expect(createClient).not.toHaveBeenCalled()
})
test('actor and access proof are checked before a list or mutation',async()=>{
  jest.mocked(cookies).mockResolvedValue({has:()=>false} as unknown as Awaited<ReturnType<typeof cookies>>)
  const rpc=jest.fn().mockResolvedValue({data:false})
  const from=jest.fn()
  jest.mocked(createClient).mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:actor}}})},rpc,from})
  expect((await listContracts({...scope,actor:scope.site},filters)).error).toBeTruthy()
  expect(rpc).not.toHaveBeenCalled()
  expect((await saveContract(scope,draft)).error).toBeTruthy()
  expect(rpc).toHaveBeenCalledWith('sales_contract_access',{p_site:scope.site})
  expect(from).not.toHaveBeenCalled()
})