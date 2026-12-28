/** @jest-environment node */
import { PDFDocument, PDFName, PageSizes, degrees } from 'pdf-lib'
import { recordsPdfBlob } from '@/app/records/[id]/record-output'
import { previewOutput } from '@/app/contracts/preview-output'
import { renderAgreement,renderFinal,renderPartial,digest,previewReceipt } from '@/app/contracts/signing/pdf'
import { consent,defaultPlan,initialParties,prepare } from '@/app/contracts/signing/schema'
import type { ContractDetail } from '@/app/contracts/model'
import { randomUUID } from 'node:crypto'

const row:ContractDetail={id:randomUUID(),revision:2,status:'review',recipients:['Buyer','Seller'],customer:'Acme',
  body:'Mutual confidentiality',title:'NDA',terms:null,renewal:null,quotation_id:null,deal_id:null,subscription_id:null,
  updated_at:'2026-10-15T18:00:00Z',created_at:'2026-10-10T18:00:00Z',lead_id:randomUUID(),versions:[]}
const input={id:row.id,revision:2,ordered:true,parties:initialParties(row.recipients).map((p,i)=>({...p,email:`party${i}@example.test`})),
  original:null,plan:defaultPlan,days:10}
test('stable signing pages bind the original, signer fields, exact revision and certificate',async()=>{
  const original=await PDFDocument.create()
  original.addPage().drawText('Attachment')
  const prepared=prepare.parse({...input,original:Buffer.from(await original.save()).toString('base64')})
  const rendered=await renderAgreement(row,prepared)
  expect(rendered.pages).toBe(3)
  expect((await renderAgreement(row,prepared)).digest).toBe(rendered.digest)
  const key=randomUUID(),actor=randomUUID(),site=randomUUID()
  const proof=previewReceipt(key,actor,site,prepared,rendered.digest)
  expect(previewReceipt(key,actor,site,{...prepared,parties:prepared.parties.map(p=>({...p,email:'other@example.test'}))},rendered.digest)).not.toBe(proof)
  expect(previewReceipt(key,randomUUID(),site,prepared,rendered.digest)).not.toBe(proof)
  expect((await renderAgreement({...row,body:'Other'},prepared)).digest).not.toBe(rendered.digest)
  const receipt={...rendered,id:randomUUID(),revision:2,consent,completed:row.updated_at,
    parties:prepared.parties.map((p,i)=>({...p,position:i+1,answers:[p.name],at:row.updated_at}))}
  const bytes=Buffer.from(await renderFinal(receipt),'base64')
  const partial=Buffer.from(await renderPartial({...receipt,parties:receipt.parties.slice(0,1)}),'base64')
  expect((await PDFDocument.load(partial)).getPageCount()).toBe(rendered.pages)
  expect(digest(partial)).not.toBe(rendered.digest)
  await expect(renderPartial({...receipt,parties:[]})).rejects.toThrow()
  await expect(renderPartial({...receipt,parties:[{...receipt.parties[0],at:''}]})).rejects.toThrow()
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4)
  expect(digest(bytes)).not.toBe(rendered.digest)
  await expect(renderFinal({...receipt,digest:'bad'})).rejects.toThrow()
})
test.each(['A4','Letter','Legal'] as const)('keeps %s throughout preview, execution, schedule and certificate without resizing attachments',async paper_size=>{
  const agreement={...row,paper_size,body:'Terms and conditions.\n'.repeat(120)}
  const [width,height]=PageSizes[paper_size]
  const preview=await recordsPdfBlob([previewOutput(agreement)])
  const pages=(await PDFDocument.load(await preview.arrayBuffer())).getPages()
  expect(pages.length).toBeGreaterThan(1)
  for (const page of pages) expect(page.getSize()).toEqual({width,height})
  const original=await PDFDocument.create()
  original.addPage([420,600])
  const rendered=await renderAgreement(agreement,{...input,original:Buffer.from(await original.save()).toString('base64')})
  const final=await renderFinal({...rendered,id:randomUUID(),revision:2,consent,completed:row.updated_at,
    parties:input.parties.map((p,i)=>({...p,position:i+1,answers:[p.name],at:row.updated_at}))})
  const signed=await PDFDocument.load(Buffer.from(final,'base64'))
  expect(signed.getPageCount()).toBeGreaterThan(4)
  signed.getPages().forEach((page,i)=>expect(page.getSize()).toEqual(i===1?{width:420,height:600}:{width,height}))
})
test('rejects active content, unsupported page transforms, invalid placement and ambiguous parties',async()=>{
  const bad=await PDFDocument.create()
  const page=bad.addPage()
  page.setRotation(degrees(90))
  const render=async()=>renderAgreement(row,{...input,original:Buffer.from(await bad.save()).toString('base64')})
  await expect(render()).rejects.toThrow()
  page.setRotation(degrees(0));bad.catalog.set(PDFName.of('OpenAction'),PDFName.of('JavaScript'))
  await expect(render()).rejects.toThrow()
  expect(prepare.safeParse({...input,parties:[input.parties[0],input.parties[0]]}).success).toBe(false)
  const overlap=input.parties.map(p=>({...p,fields:input.parties[0].fields}))
  await expect(renderAgreement(row,{...input,parties:overlap})).rejects.toThrow()
  await expect(renderAgreement({...row,revision:3},input)).rejects.toThrow()
})