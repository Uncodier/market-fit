/** @jest-environment node */
import {randomBytes,randomUUID} from 'node:crypto'
import {cookies} from 'next/headers'
import {requestCode,verifyCode,inspect,respond,signedCopy} from '@/app/sign/actions'
import {gateway,notice} from '@/app/contracts/signing/gateway'
import {requireSignedCart} from '@/app/commerce/contract-checkout'
import type {ProcessedCheckoutLine} from '@/app/commerce/checkout-types'

jest.mock('next/headers',()=>({cookies:jest.fn()}))
jest.mock('next/server',()=>({after:jest.fn()}))
jest.mock('@/app/contracts/signing/gateway',()=>({gateway:jest.fn(),notice:jest.fn(),processEnvelope:jest.fn()}))
const rpc=jest.mocked(gateway)
const credential=()=>randomBytes(24).toString('base64url')
const token=credential()
const decision={op:'accept' as const,digest:'a'.repeat(64),consent:true,answers:['Buyer'],note:''}
function demo(active:boolean) {
  jest.mocked(cookies).mockResolvedValue({has:()=>active} as unknown as Awaited<ReturnType<typeof cookies>>)
}
beforeEach(()=>{jest.resetAllMocks();demo(false)})

test('a challenge sends a generated code only to the admitted mailbox; neither is returned to the client',async()=>{
  rpc.mockResolvedValueOnce({to:'signer@example.test'})
  jest.mocked(notice).mockResolvedValue(true)
  expect(await requestCode(token)).toBe(true)
  expect(notice).toHaveBeenCalledWith('signer@example.test','verify',expect.stringMatching(/^\d{8}$/))
  rpc.mockResolvedValueOnce({verified:true})
  const response=await verifyCode(token,'12345678')
  expect(response.data).not.toBe(token)
  expect(response.data).toMatch(/^[\w-]{32}$/)
})
test('preview and download are isolated and require a fresh verified credential',async()=>{
  demo(true)
  expect(await requestCode(token)).toBe(false)
  expect((await verifyCode(token,'12345678')).error).toBeTruthy()
  expect(await signedCopy(token)).toBeNull()
  expect((await respond(token,decision)).error).toBeTruthy()
  demo(false)
  expect((await inspect('wrong')).error).toBeTruthy()
  expect((await respond(token,{...decision,consent:false})).error).toBeTruthy()
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({role:'viewer',digest:decision.digest})
  expect((await respond(token,decision)).error).toBeTruthy()
  expect(rpc).toHaveBeenCalledTimes(1)
})
test('non-payers never ask for a payment link',async()=>{
  rpc.mockResolvedValueOnce({payer:false,final:true})
  expect((await inspect(token)).data?.invoices).toEqual([])
  expect(rpc).toHaveBeenCalledTimes(1)
})
test('checkout must match its server-resolved line set and denies unavailable policy reads',async()=>{
  const call=jest.fn().mockResolvedValue({data:false})
  const item=randomUUID()
  const input={supabase:{rpc:call},siteId:randomUUID(),finalLeadId:randomUUID(),orderCurrency:'USD',
    processedLines:[{catalog_item_id:item,quantity:2,unit_price:40} as ProcessedCheckoutLine]}
  await expect(requireSignedCart({...input,finalLeadId:undefined},80)).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  await expect(requireSignedCart(input,80)).rejects.toThrow()
  expect(call).toHaveBeenCalledWith('contract_cart_allowed',expect.objectContaining({p_amount:80,p_lines:[{item,quantity:2,price:40}]}))
  call.mockResolvedValueOnce({error:{code:'42501'},data:true})
  await expect(requireSignedCart(input,80)).rejects.toThrow()
})