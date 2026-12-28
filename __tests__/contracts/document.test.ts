/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { GET } from '@/app/api/contracts/document/route'
import { manage } from '@/app/contracts/signing/manage'

jest.mock('@/app/contracts/signing/manage',()=>({manage:jest.fn()}))

const site=randomUUID(),actor=randomUUID(),id=randomUUID()
const url=`https://example.test/api/contracts/document?site=${site}&actor=${actor}&id=${id}&revision=3&op=`

test('only authorized, read-only document operations can return private PDF bytes',async()=>{
  for (const op of ['activate','remind','final&op=void','final&revision=1','original','document&other=1']) {
    expect((await GET(new Request(url+op))).status).toBe(400)
  }
  expect(manage).not.toHaveBeenCalled()
  jest.mocked(manage).mockResolvedValueOnce({error:'Denied'})
  expect((await GET(new Request(url+'final'))).status).toBe(404)
  const bytes=Buffer.from('%PDF-1.7\nsigned\n%%EOF')
  jest.mocked(manage).mockResolvedValueOnce({data:{file:bytes.toString('base64')}})
  const response=await GET(new Request(url+'final'))
  expect(manage).toHaveBeenLastCalledWith({site,actor},{id,revision:3,op:'final'})
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(response.headers.get('content-type')).toBe('application/pdf')
  expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
  jest.mocked(manage).mockResolvedValueOnce({data:{file:bytes.toString('base64')}})
  const partial=await GET(new Request(url+'partial'))
  expect(manage).toHaveBeenLastCalledWith({site,actor},{id,revision:3,op:'partial'})
  expect(partial.headers.get('cache-control')).toContain('no-store')
})